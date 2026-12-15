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
function parseOffset(value) {
  const offset = Number(value ?? 0);
  if (!Number.isInteger(offset) || offset < 0 || offset > 100000) throw new ValidationError('Invalid offset');
  return offset;
}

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
      // Unverified automatic save: keep the candidates so it can be fixed on the album page.
      if (added.created && albumData.matchCandidates?.length) {
        const verified = (await client.query('SELECT verified FROM albums WHERE id = $1', [albumId])).rows[0].verified;
        if (!verified) await shelf.setMatchCandidates(client, added.id, albumData.matchCandidates);
      }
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

  router.get('/collection', handle(async (req, res) => {
    res.json(await shelf.collection());
  }));

  router.get('/archive', handle(async (req, res) => {
    res.json(await shelf.archivedEntries({ limit: 100, offset: parseOffset(req.query.offset) }));
  }));

  const VIEWS = ['favorites', 'to_listen', 'deep_dive', 'done'];
  router.get('/list', handle(async (req, res) => {
    const view = req.query.view;
    if (!VIEWS.includes(view)) throw new ValidationError(`view must be one of: ${VIEWS.join(', ')}`);
    res.json(await shelf.listView(view, { limit: 100, offset: parseOffset(req.query.offset) }));
  }));

  router.put('/favorites/order', handle(async (req, res) => {
    const ids = req.body?.ids;
    if (!Array.isArray(ids) || ids.length > 5000) throw new ValidationError('ids must be a list');
    const ok = await shelf.reorderFavorites(ids.map(parseId));
    if (!ok) return res.status(409).json({ error: 'Favorites changed since this page loaded. Reload and try again.' });
    res.status(204).end();
  }));

  // Which Last.fm chart albums are already on the shelf.
  router.post('/lookup', handle(async (req, res) => {
    const albums = req.body?.albums;
    if (!Array.isArray(albums) || albums.length > 50) throw new ValidationError('albums must be a list of up to 50');
    const clean = albums.map(a => ({
      artist: typeof a?.artist === 'string' ? a.artist.slice(0, 200) : '',
      title: typeof a?.title === 'string' ? a.title.slice(0, 200) : '',
    }));
    res.json(await shelf.lookupByName(clean));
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

  // Permanent: only for archived albums (archive first, from the album page).
  router.delete('/:id', handle(async (req, res) => {
    const deleted = await shelf.deleteArchived(parseId(req.params.id));
    if (!deleted) return res.status(404).json({ error: 'Not in the archive' });
    res.status(204).end();
  }));

  router.post('/:id/restore', handle(async (req, res) => {
    const entry = await shelf.restoreEntry(parseId(req.params.id));
    if (!entry) return res.status(404).json({ error: 'Not on the shelf' });
    res.json(entry);
  }));

  // Fix an unverified album: point the entry at a picked candidate.
  router.post('/:id/match', handle(async (req, res) => {
    const id = parseId(req.params.id);
    const pick = req.body?.pick;
    if (!pick || !['deezer', 'musicbrainz'].includes(pick.source)) throw new ValidationError('Pick a Deezer or MusicBrainz candidate');
    const albumData = await prepareAlbum(pick);
    const result = await db.transaction(async client => {
      const albumId = await upsertAlbum(client, albumData);
      const outcome = await shelf.rematch(client, id, albumId);
      return { albumId, outcome };
    });
    if (!result.outcome) return res.status(404).json({ error: 'Not on the shelf' });
    if (result.outcome.conflictEntryId) {
      return res.status(409).json({ error: 'That album is already on your shelf.', entryId: result.outcome.conflictEntryId });
    }
    enrichInBackground(db, result.albumId);
    res.json({ entry: await shelf.getEntry(id), log: await shelf.listLog(id) });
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

  router.get('/', handle(async (req, res) => {
    res.json(await shelf.diary({ limit: 100, offset: parseOffset(req.query.offset) }));
  }));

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
