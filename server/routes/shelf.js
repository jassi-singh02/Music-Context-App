const express = require('express');
const { prepareAlbum, upsertAlbum, enrichInBackground, needsEnrichment } = require('../lib/resolver');
const { parseEntryPatch, parseLogEntry, parseNewEntry, ValidationError } = require('../lib/shelf-rules');
const { UpstreamError } = require('../lib/http');
const { parseTagNames } = require('../lib/tags');
const { RATING_BUCKETS, REVIEW_SORTS } = require('../lib/shelf-store');

const ID = /^\d{1,12}$/;

function parseId(value) {
  if (!ID.test(String(value))) throw new ValidationError('Invalid id');
  return Number(value);
}

function parseOffset(value) {
  const offset = Number(value ?? 0);
  if (!Number.isInteger(offset) || offset < 0 || offset > 100000) throw new ValidationError('Invalid offset');
  return offset;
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

function parseQuery(value) {
  if (value === undefined || value === '') return '';
  if (typeof value !== 'string' || value.length > 100) throw new ValidationError('Search text must be under 100 characters');
  return value.trim();
}

function shelfRouter({ db, shelf, tags, lastfmSync = null, writeups = null, spotifyAlbums = null, spotifyLibrary = null, moods = null }) {
  const router = express.Router();

  // Add: resolve the pick to an album and put it in the Collection, queued
  // ({ pick, queued: true, sourceType }) or collected with an optional first
  // log entry and tags ({ pick, log, tags: [names], sourceType }). An
  // archived album comes back.
  router.post('/', handle(async (req, res) => {
    const action = parseNewEntry(req.body);
    const tagNames = parseTagNames(req.body?.tags);
    if (action.queued && tagNames.length) throw new ValidationError('Tags go with Collect, not Queue');
    // { source: 'album', id }: an album the app already has (its own page, a rec).
    const pick = req.body?.pick;
    const existingAlbumId = pick?.source === 'album' ? parseId(pick.id) : null;
    if (existingAlbumId && !(await shelf.getAlbum(existingAlbumId))) return res.status(404).json({ error: 'No such album' });
    const albumData = existingAlbumId ? {} : await prepareAlbum(pick);
    const result = await db.transaction(async client => {
      const albumId = existingAlbumId ?? await upsertAlbum(client, albumData);
      const added = await shelf.saveAction(client, albumId, action);
      if (tagNames.length) await tags.attachNames(client, albumId, tagNames);
      // Saved from History: remember the Last.fm spelling so its plays count.
      if (pick.source === 'lastfm' && pick.artist && pick.title) {
        await shelf.rememberLastfmName(client, albumId, pick.artist, pick.title);
      }
      // Unverified automatic save: keep the candidates so it can be fixed on the album page.
      if (added.created && albumData.matchCandidates?.length) {
        const verified = (await client.query('SELECT verified FROM albums WHERE id = $1', [albumId])).rows[0].verified;
        if (!verified) await shelf.setMatchCandidates(client, added.id, albumData.matchCandidates);
      }
      return { albumId, ...added };
    });

    // Country, release-group link and writeups fill in afterwards (MusicBrainz is slow).
    if (writeups) writeups.ensureInBackground(result.albumId);
    else enrichInBackground(db, result.albumId);
    // Its Spotify album, for exact links (no-op without a Spotify key).
    spotifyAlbums?.ensureInBackground(result.albumId);
    // Its mood, if Spotify was matched already (otherwise the match asks for it).
    moods?.ensureInBackground(result.albumId);
    // Collect (not Queue) saves it to your Spotify library once it has an exact match.
    if (!action.queued && spotifyLibrary) {
      spotifyLibrary.want(result.albumId).catch(error => console.error('Spotify library:', error.message));
    }
    // Last.fm track count for ≈full listens, likewise.
    if (result.created && lastfmSync) {
      lastfmSync.fillTrackCounts([result.albumId]).catch(error => console.error('Track count:', error.message));
    }

    res.status(result.created ? 201 : 200).json({
      created: result.created,
      entry: await shelf.getEntry(result.id),
    });
  }));

  router.get('/recent', handle(async (req, res) => {
    res.json(await shelf.recentEntries());
  }));

  router.get('/archive', handle(async (req, res) => {
    res.json(await shelf.archivedEntries({ limit: 100, offset: parseOffset(req.query.offset) }));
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

  // Toggles the queue tag or edits the source. Returns { entry }.
  router.patch('/:id', handle(async (req, res) => {
    const result = await shelf.updateEntry(parseId(req.params.id), parseEntryPatch(req.body));
    if (!result) return res.status(404).json({ error: 'Not on the shelf' });
    res.json(result);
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
      return res.status(409).json({ error: 'That album is already on your shelf.', entryId: result.outcome.conflictEntryId, albumId: result.albumId });
    }
    // A rematch is a different album: refetch its writeups from scratch.
    if (writeups) writeups.ensure(result.albumId, { force: true }).catch(error => console.error('Writeups:', error.message));
    else enrichInBackground(db, result.albumId);
    // It may carry a UPC now: look its Spotify album up again (a manual pick stays).
    spotifyAlbums?.ensure(result.albumId, { force: true }).catch(error => console.error('Spotify match:', error.message));
    if (lastfmSync) await lastfmSync.fillTrackCounts([result.albumId]).catch(error => console.error('Track count:', error.message));
    res.json({ entry: await shelf.getEntry(id), log: await shelf.listLog(id) });
  }));

  // Personal tags on an album in the Collection: add one by name, remove one
  // by id. Both return { tags } (the album's tags, A–Z).
  router.post('/:id/tags', handle(async (req, res) => {
    const result = await tags.addToEntry(parseId(req.params.id), req.body?.name);
    if (!result) return res.status(404).json({ error: 'Not in your Collection' });
    res.json({ tags: result });
  }));

  router.delete('/:id/tags/:tagId', handle(async (req, res) => {
    const result = await tags.removeFromEntry(parseId(req.params.id), parseId(req.params.tagId));
    if (!result) return res.status(404).json({ error: 'Not in your Collection' });
    res.json({ tags: result });
  }));

  // Logging takes the album out of the queue unless keepInQueue. Returns { logEntry, entry }.
  router.post('/:id/log', handle(async (req, res) => {
    const result = await shelf.addLogEntry(parseId(req.params.id), parseLogEntry(req.body), {
      keepInQueue: req.body?.keepInQueue === true,
    });
    if (!result) return res.status(404).json({ error: 'Not on the shelf' });
    res.status(201).json(result);
  }));

  // Last.fm plays: which library rows count, candidates to link, link/unlink.
  router.get('/:id/plays', handle(async (req, res) => {
    const detail = await shelf.playsDetail(parseId(req.params.id));
    if (!detail) return res.status(404).json({ error: 'Not on your shelf' });
    res.json(detail);
  }));

  router.get('/:id/plays/candidates', handle(async (req, res) => {
    const candidates = await shelf.playsCandidates(parseId(req.params.id), parseQuery(req.query.q));
    if (!candidates) return res.status(404).json({ error: 'Not on your shelf' });
    res.json({ candidates });
  }));

  router.post('/:id/plays/links', handle(async (req, res) => {
    const id = parseId(req.params.id);
    const albumId = await shelf.linkPlays(id, parseId(req.body?.libraryId));
    if (albumId === null) return res.status(404).json({ error: 'Not on your shelf' });
    if (albumId === false) return res.status(404).json({ error: 'That Last.fm album is no longer in your library' });
    // Best effort: the linked name may now be the most-played variant.
    if (lastfmSync) await lastfmSync.fillTrackCounts([albumId]).catch(error => console.error('Track count:', error.message));
    res.json({ entry: await shelf.getEntry(id), plays: await shelf.playsDetail(id) });
  }));

  router.delete('/:id/plays/links/:libraryId', handle(async (req, res) => {
    const id = parseId(req.params.id);
    const removed = await shelf.unlinkPlays(id, parseId(req.params.libraryId));
    if (!removed) return res.status(404).json({ error: 'No such link' });
    res.json({ entry: await shelf.getEntry(id), plays: await shelf.playsDetail(id) });
  }));

  return router;
}

// The Reviews tab's query: ?year=2026&q=&rating=9plus|7to8|under7|unrated
// &notes=1&sort=newest|oldest|high|low&offset=. Anything else is a 400.
function parseReviewsQuery(query) {
  const year = query.year === undefined || query.year === '' ? null : Number(query.year);
  if (year !== null && !(Number.isInteger(year) && year >= 1900 && year <= 2100)) throw new ValidationError('Invalid year');
  const rating = query.rating || null;
  if (rating !== null && !Object.hasOwn(RATING_BUCKETS, rating)) throw new ValidationError('Invalid rating filter');
  const sort = query.sort || 'newest';
  if (!Object.hasOwn(REVIEW_SORTS, sort)) throw new ValidationError('Invalid sort');
  return { year, q: parseQuery(query.q), rating, sort, notesOnly: query.notes === '1', offset: parseOffset(query.offset) };
}

function logRouter({ shelf, reviewStats = null }) {
  const router = express.Router();

  router.get('/', handle(async (req, res) => {
    res.json(await shelf.reviews({ limit: 100, ...parseReviewsQuery(req.query) }));
  }));

  // The stats band: ?year= for the year's numbers (default this year).
  router.get('/stats', handle(async (req, res) => {
    if (!reviewStats) return res.status(503).json({ error: 'Stats aren’t available' });
    const { year } = parseReviewsQuery({ year: req.query.year });
    res.json(await reviewStats.stats({ year: year ?? new Date().getFullYear() }));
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

module.exports = { shelfRouter, logRouter, parseReviewsQuery };
