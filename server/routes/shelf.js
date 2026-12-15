const express = require('express');
const { prepareAlbum, upsertAlbum, enrichInBackground, needsEnrichment } = require('../lib/resolver');
const { parseEntryPatch, parseLogEntry, ValidationError } = require('../lib/shelf-rules');
const { UpstreamError } = require('../lib/http');

const ID = /^\d{1,12}$/;

function parseId(value) {
  if (!ID.test(String(value))) throw new ValidationError('Invalid id');
  return Number(value);
}

// Maps known error types to responses; everything else is a 500.
function handle(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      if (error instanceof ValidationError) return res.status(400).json({ error: error.message });
      if (error instanceof UpstreamError) {
        console.error('Shelf (upstream):', error.message);
        return res.status(502).json({ error: 'Could not reach the album database. Try again in a moment.' });
      }
      console.error('Shelf:', error);
      res.status(500).json({ error: 'Something went wrong' });
    }
  };
}

function shelfRouter({ db, shelf }) {
  const router = express.Router();

  // Save from the action row: resolve the pick to an album, then add it to the shelf.
  router.post('/', handle(async (req, res) => {
    const { pick, status, favorite, deepDive, sourceType } = req.body || {};
    const albumData = await prepareAlbum(pick);
    const result = await db.transaction(async client => {
      const albumId = await upsertAlbum(client, albumData);
      const added = await shelf.addToShelf(client, albumId, { status, favorite, deepDive, sourceType });
      return { albumId, ...added };
    });

    // Country and release-group link fill in afterwards (MusicBrainz is slow).
    enrichInBackground(db, result.albumId);

    res.status(result.created ? 201 : 200).json({
      created: result.created,
      entry: await shelf.getEntry(result.id),
    });
  }));

  router.get('/recent', handle(async (req, res) => {
    res.json(await shelf.recentEntries());
  }));

  router.get('/:id', handle(async (req, res) => {
    const id = parseId(req.params.id);
    const entry = await shelf.getEntry(id);
    if (!entry) return res.status(404).json({ error: 'Not on the shelf' });
    // Retry enrichment that failed earlier (throttled per album).
    if (needsEnrichment(entry.album)) enrichInBackground(db, entry.album.id);
    res.json({ entry, log: await shelf.listLog(id) });
  }));

  router.patch('/:id', handle(async (req, res) => {
    const entry = await shelf.updateEntry(parseId(req.params.id), parseEntryPatch(req.body));
    if (!entry) return res.status(404).json({ error: 'Not on the shelf' });
    res.json(entry);
  }));

  router.post('/:id/archive', handle(async (req, res) => {
    const entry = await shelf.archiveEntry(parseId(req.params.id));
    if (!entry) return res.status(404).json({ error: 'Not on the shelf' });
    res.json(entry);
  }));

  router.post('/:id/restore', handle(async (req, res) => {
    const entry = await shelf.restoreEntry(parseId(req.params.id));
    if (!entry) return res.status(404).json({ error: 'Not on the shelf' });
    res.json(entry);
  }));

  router.post('/:id/log', handle(async (req, res) => {
    const logEntry = await shelf.addLogEntry(parseId(req.params.id), parseLogEntry(req.body));
    if (!logEntry) return res.status(404).json({ error: 'Not on the shelf' });
    res.status(201).json(logEntry);
  }));

  return router;
}

function logRouter({ shelf }) {
  const router = express.Router();

  router.patch('/:id', handle(async (req, res) => {
    const logEntry = await shelf.updateLogEntry(parseId(req.params.id), parseLogEntry(req.body, { partial: true }));
    if (!logEntry) return res.status(404).json({ error: 'Log entry not found' });
    res.json(logEntry);
  }));

  router.delete('/:id', handle(async (req, res) => {
    const deleted = await shelf.deleteLogEntry(parseId(req.params.id));
    if (!deleted) return res.status(404).json({ error: 'Log entry not found' });
    res.status(204).end();
  }));

  return router;
}

module.exports = { shelfRouter, logRouter };
