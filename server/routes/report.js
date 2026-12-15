const express = require('express');
const { isValidPeriod, VALID_PERIODS, PERIOD_LABELS } = require('../lib/lastfm');

const REPORT_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    throughLine: { type: 'string' },
  },
  // No recommendations until Phase 2, when every rec is checked against the catalog.
  required: ['summary', 'throughLine'],
  additionalProperties: false,
};

function buildPrompt(period, albums) {
  const albumLines = albums
    .map(a => `${a.name} — ${a.artist.name} — ${a.playcount} plays`)
    .join('\n');

  return (
    `You are characterizing a listener's top albums for a given period.\n` +
    `Period: ${PERIOD_LABELS[period]}. Albums, most-played first:\n` +
    `${albumLines}.\n` +
    `Write a \`summary\` (3–5 sentences, plain prose, no markdown). Do not just restate the play counts — the user can already see those. Instead:\n` +
    `- Identify the through-line connecting the most-played albums (shared era, genre, sound, or artist lineage) and name the specific albums that justify it. If there is genuinely no common thread, say so plainly and describe the contrast — do not invent a theme.\n` +
    `- Interpret the shape of the play counts as listening behavior (one dominant obsession vs. evenly spread vs. a long tail), not just the raw numbers.\n` +
    `- You may include one non-obvious but factual observation connecting two or more albums (a shared producer, scene, or pivotal moment) — but only if you are confident it is true. If not, omit it.\n` +
    `Ground every claim in facts about the albums and artists, never in guesses about the listener's mood or emotional state.\n` +
    `Then set \`throughLine\`: a short phrase (3–8 words) naming the thread connecting this period's listening, consistent with the through-line in your summary.\n` +
    `If there is no coherent thread, set \`throughLine\` to a brief honest phrase naming the eclecticism.`
  );
}

function reportRouter({ lastfm, claude }) {
  const router = express.Router();

  router.post('/', async (req, res) => {
    const period = req.body?.period;
    if (!isValidPeriod(period)) {
      return res.status(400).json({ error: `Invalid period. Must be one of: ${VALID_PERIODS.join(', ')}` });
    }

    let albums;
    try {
      albums = await lastfm.getTopAlbums(period, 5);
    } catch (error) {
      console.error('Report (Last.fm):', error.message);
      return res.status(502).json({ error: 'Failed to fetch albums from Last.fm' });
    }
    if (albums.length === 0) {
      return res.status(404).json({ error: 'No albums to report on for this period' });
    }

    try {
      res.json(await claude.askJson({ prompt: buildPrompt(period, albums), schema: REPORT_SCHEMA }));
    } catch (error) {
      console.error('Report (Claude):', error.message);
      res.status(502).json({ error: 'Failed to generate report' });
    }
  });

  return router;
}

module.exports = reportRouter;
