const express = require('express');
const albumsRouter = require('../routes/albums');
const searchRouter = require('../routes/search');
const { shelfRouter, logRouter } = require('../routes/shelf');
const collectionRouter = require('../routes/collection');
const { createShelfStore } = require('./shelf-store');
const { createTagStore } = require('./tags');
const tagsRouter = require('../routes/tags');
const savedShelvesRouter = require('../routes/saved-shelves');
const { createSavedShelves } = require('./saved-shelves');
const { createLastfmSync } = require('./lastfm-sync');
const lastfmRouter = require('../routes/lastfm');
const albumPageRouter = require('../routes/album-page');
const recsRouter = require('../routes/recs');
const inboxRouter = require('../routes/inbox');
const pileRouter = require('../routes/pile');
const rateRouter = require('../routes/rate');
const { createRatePass } = require('./rate-pass');
const { createReviewStats } = require('./review-stats');
const { createPile } = require('./pile');
const { createInbox } = require('./inbox');
const { createRecs } = require('./recs');
const { createWriteups } = require('./writeups');
const { createDiscogs } = require('./writeups/discogs');
const { createEveryone } = require('./everyone');
const { createAlbumLookup } = require('./album-lookup');
const { createAlbumPrep } = require('./album-prep');
const { createAlbumYears } = require('./album-years');
const { createSpotify, createGate } = require('./spotify');
const { createSpotifyAlbums } = require('./spotify-albums');
const { createReccoBeats } = require('./reccobeats');
const { createMoods } = require('./moods');
const { createSpotifyUser } = require('./spotify-user');
const { createSpotifyLibrary } = require('./spotify-library');
const { createSpotifySync } = require('./spotify-sync');
const { createShelfMembership } = require('./shelf-membership');
const spotifyRouter = require('../routes/spotify');

// Everything that belongs to one database: its stores, its background jobs and
// the routes under /api. The server makes one for DATABASE_URL.
// makeClaude(onUsage) returns the Claude client, so usage is logged to this database.
// Nothing runs in the background until start().
function createConsole({ config, db, lastfm, makeClaude }) {
  // Every Claude call is logged to claude_usage (when there's a database) for cost checks.
  async function recordUsage({ kind, albumId = null, model, usage }) {
    if (!db.configured) return;
    await db.query(
      `INSERT INTO claude_usage (kind, album_id, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, web_searches)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [kind, albumId, model, usage.input_tokens || 0, usage.output_tokens || 0,
        usage.cache_read_input_tokens || 0, usage.cache_creation_input_tokens || 0,
        usage.server_tool_use?.web_search_requests || 0],
    );
  }
  const claude = makeClaude(recordUsage);
  const shelf = db.configured ? createShelfStore(db) : null;
  const tags = db.configured ? createTagStore(db) : null;
  const savedShelves = db.configured ? createSavedShelves(db) : null;
  // Daily Last.fm library sync (plays). Off when LASTFM_SYNC=off, e.g. for test servers.
  const pile = db.configured ? createPile({ db, minPlays: config.listenedPileMinPlays }) : null;
  const ratePass = db.configured ? createRatePass({ db, shelf, tags }) : null;
  const reviewStats = db.configured ? createReviewStats({ db, ratePass }) : null;
  const lastfmSync = db.configured ? createLastfmSync({ db, lastfm }) : null;
  // What's been written about an album (MusicBrainz, Wikipedia; Discogs live). Never calls Claude.
  const writeups = db.configured ? createWriteups({ db, discogs: createDiscogs({ token: config.discogsToken }) }) : null;
  // Exact Spotify albums (the app's own key; no login). Without SPOTIFY_CLIENT_ID
  // and SPOTIFY_CLIENT_SECRET albums keep search links. Daily sweep over the
  // Collection; off when SPOTIFY_SWEEP=off (test servers).
  // One pause for every Spotify call (the quota covers the whole developer
  // account), stored so a restart doesn't call before Spotify said to.
  const spotifyGate = createGate({
    onPause: until => {
      if (db.configured) {
        db.query('UPDATE spotify_account SET paused_until = $1 WHERE id = 1', [new Date(until)])
          .catch(error => console.error('Spotify pause:', error.message));
      }
    },
  });
  const spotify = createSpotify({ clientId: config.spotifyClientId, clientSecret: config.spotifyClientSecret, gate: spotifyGate });
  // Your Spotify login (S3): shelves synced to playlists, Collect saved to your
  // library. Background syncing is off when SPOTIFY_SYNC=off (test servers).
  const spotifyUser = db.configured
    ? createSpotifyUser({ db, clientId: config.spotifyClientId, clientSecret: config.spotifyClientSecret, gate: spotifyGate })
    : null;
  let spotifySync = null;
  const markSpotifyDirty = () => spotifySync?.markDirty();
  const spotifyLibrary = spotifyUser ? createSpotifyLibrary({ db, user: spotifyUser, onChange: markSpotifyDirty }) : null;
  // Mood scores (energy, feel) from ReccoBeats, found by Spotify album id, so a
  // new match asks for one. Daily sweep; off when MOODS_SWEEP=off (test servers).
  const moods = db.configured ? createMoods({ db, reccobeats: createReccoBeats(), onChange: markSpotifyDirty }) : null;
  const spotifyAlbums = db.configured
    ? createSpotifyAlbums({ db, spotify, onChange: id => { markSpotifyDirty(); moods.ensureInBackground(id); } })
    : null;
  const everyone = db.configured ? createEveryone({ db, lastfm }) : null;
  if (spotifyUser) {
    spotifySync = createSpotifySync({
      db, user: spotifyUser, spotify, membership: createShelfMembership({ db }), everyone, library: spotifyLibrary,
    });
  }
  const spotifyBackground = process.env.SPOTIFY_SYNC !== 'off';
  if (spotifySync && !spotifyBackground) spotifySync.markDirty = () => {};
  // Album pages for albums off the shelf: found or matched by name, writeups fetched once made.
  const albumLookup = writeups ? createAlbumLookup({ db, onSaved: id => writeups.ensureInBackground(id) }) : null;
  // Daily: albums you've just started hearing get their page ready. Off when ALBUM_PREP=off (test servers).
  const albumPrep = albumLookup ? createAlbumPrep({ db, albumLookup, writeups }) : null;
  // Years (D3): Collection and rec albums with no confirmed year get another
  // MusicBrainz lookup daily, and rec albums as recs are made. Off when YEARS_CHECK=off (test servers).
  const albumYears = db.configured ? createAlbumYears({ db, writeups }) : null;
  const recs = db.configured ? createRecs({ db, claude, lastfm, shelf, tags, lastfmSync, writeups, spotifyAlbums, spotifyLibrary, moods, albumYears }) : null;
  // Weekly inbox: checked hourly, built when the last batch is over 7 days old.
  // Off when INBOX_RECS=off (test servers too, since each batch calls Claude).
  const inbox = recs ? createInbox({ db, claude, lastfm, recs }) : null;

  const router = express.Router();
  router.use('/albums', albumsRouter({ lastfm }));

  // Shelf features need the database.
  function requireDb(req, res, next) {
    if (!db.configured) return res.status(503).json({ error: 'Database not configured' });
    next();
  }
  // A write that could move a synced shelf (or the library): sync in ~10 s.
  router.use(['/shelf', '/log', '/collection', '/tags', '/shelves', '/recs', '/albums'], (req, res, next) => {
    if (req.method !== 'GET' && spotifySync) {
      res.on('finish', () => { if (res.statusCode < 400) spotifySync.markDirty(); });
    }
    next();
  });
  router.use('/search', requireDb, searchRouter({ shelf }));
  router.use('/shelf', requireDb, shelfRouter({ db, shelf, tags, lastfmSync, writeups, spotifyAlbums, spotifyLibrary, moods }));
  router.use('/collection', requireDb, collectionRouter({ db }));
  router.use('/lastfm', requireDb, lastfmRouter({ lastfmSync }));
  // Album pages by id; GET /api/albums itself (the Last.fm chart) is answered above.
  router.use('/albums', requireDb, albumPageRouter({ db, shelf, tags, recs, writeups, everyone, albumLookup, spotifyAlbums, spotify, moods }));
  router.use('/recs', requireDb, recsRouter({ recs }));
  router.use('/inbox', requireDb, inboxRouter({ inbox }));
  router.use('/log', requireDb, logRouter({ shelf, reviewStats }));
  router.use('/pile', requireDb, pileRouter({ pile }));
  router.use('/rate', requireDb, rateRouter({ ratePass }));
  router.use('/tags', requireDb, tagsRouter({ tags }));
  router.use('/shelves', requireDb, savedShelvesRouter({ savedShelves }));
  router.use('/spotify', requireDb, spotifyRouter({ user: spotifyUser, sync: spotifySync, library: spotifyLibrary, redirectUri: config.spotifyRedirectUri }));

  async function startSpotify() {
    if (!db.configured) return;
    try {
      const { rows } = await db.query('SELECT paused_until FROM spotify_account WHERE id = 1');
      spotifyGate.restore(rows[0]?.paused_until);
    } catch (error) {
      console.error('Spotify pause (read):', error.message);
    }
    if (spotifyAlbums && process.env.SPOTIFY_SWEEP !== 'off') spotifyAlbums.start();
    if (spotifySync && spotify.configured && spotifyBackground) spotifySync.start();
  }

  // The background jobs. Each has an off switch for test servers.
  function start() {
    startSpotify();
    if (moods && process.env.MOODS_SWEEP !== 'off') moods.start();
    // Every shelf album gets its writeups stored, failures retried (writeups/sweep.js). Off when WRITEUPS_SWEEP=off (test servers).
    if (writeups && process.env.WRITEUPS_SWEEP !== 'off') writeups.start();
    if (albumPrep && process.env.ALBUM_PREP !== 'off') albumPrep.start();
    if (albumYears && process.env.YEARS_CHECK !== 'off') albumYears.start();
    if (lastfmSync && process.env.LASTFM_SYNC !== 'off') lastfmSync.start();
    if (inbox && process.env.INBOX_RECS !== 'off') inbox.start();
  }

  return { router, start, spotifyConfigured: spotify.configured };
}

module.exports = { createConsole };
