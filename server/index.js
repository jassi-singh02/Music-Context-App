const express = require('express');
const path = require('path');

const { loadConfig } = require('./lib/config');
const { createLastfmClient } = require('./lib/lastfm');
const { createClaudeClient } = require('./lib/claude');
const { createDb } = require('./lib/db');
const { createAuth } = require('./lib/auth');

const albumsRouter = require('./routes/albums');
const reportRouter = require('./routes/report');
const searchRouter = require('./routes/search');
const { shelfRouter, logRouter } = require('./routes/shelf');
const collectionRouter = require('./routes/collection');
const { createShelfStore } = require('./lib/shelf-store');
const { createTagStore } = require('./lib/tags');
const tagsRouter = require('./routes/tags');
const savedShelvesRouter = require('./routes/saved-shelves');
const { createSavedShelves } = require('./lib/saved-shelves');
const { createLastfmSync } = require('./lib/lastfm-sync');
const lastfmRouter = require('./routes/lastfm');
const albumPageRouter = require('./routes/album-page');
const recsRouter = require('./routes/recs');
const inboxRouter = require('./routes/inbox');
const pileRouter = require('./routes/pile');
const rateRouter = require('./routes/rate');
const { createRatePass } = require('./lib/rate-pass');
const { createReviewStats } = require('./lib/review-stats');
const { createPile } = require('./lib/pile');
const { createInbox } = require('./lib/inbox');
const { createRecs } = require('./lib/recs');
const { createWriteups } = require('./lib/writeups');
const { createDiscogs } = require('./lib/writeups/discogs');
const { createEveryone } = require('./lib/everyone');
const { createAlbumLookup } = require('./lib/album-lookup');
const { createAlbumPrep } = require('./lib/album-prep');
const { createAlbumYears } = require('./lib/album-years');
const { createSpotify, createGate } = require('./lib/spotify');
const { createSpotifyAlbums } = require('./lib/spotify-albums');
const { createReccoBeats } = require('./lib/reccobeats');
const { createMoods } = require('./lib/moods');
const { createSpotifyUser } = require('./lib/spotify-user');
const { createSpotifyLibrary } = require('./lib/spotify-library');
const { createSpotifySync } = require('./lib/spotify-sync');
const { createShelfMembership } = require('./lib/shelf-membership');
const spotifyRouter = require('./routes/spotify');

const config = loadConfig();
const lastfm = createLastfmClient({ apiKey: config.lastfmApiKey, username: config.lastfmUsername });
const db = createDb(config.databaseUrl);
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
const claude = createClaudeClient({ apiKey: config.anthropicApiKey, model: config.claudeModel, onUsage: recordUsage });
const auth = createAuth({ password: config.appPassword, secret: config.sessionSecret });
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
startSpotify();
if (moods && process.env.MOODS_SWEEP !== 'off') moods.start();
// Daily sweep: every shelf album gets its writeups stored. Off when WRITEUPS_SWEEP=off (test servers).
if (writeups && process.env.WRITEUPS_SWEEP !== 'off') writeups.start();
// Album pages for albums off the shelf: found or matched by name, writeups fetched once made.
const albumLookup = writeups ? createAlbumLookup({ db, onSaved: id => writeups.ensureInBackground(id) }) : null;
// Daily: albums you've just started hearing get their page ready. Off when ALBUM_PREP=off (test servers).
const albumPrep = albumLookup ? createAlbumPrep({ db, albumLookup, writeups }) : null;
if (albumPrep && process.env.ALBUM_PREP !== 'off') albumPrep.start();
// Years (D3): Collection and rec albums with no confirmed year get another
// MusicBrainz lookup daily, and rec albums as recs are made. Off when YEARS_CHECK=off (test servers).
const albumYears = db.configured ? createAlbumYears({ db, writeups }) : null;
if (albumYears && process.env.YEARS_CHECK !== 'off') albumYears.start();
const recs = db.configured ? createRecs({ db, claude, lastfm, shelf, tags, lastfmSync, writeups, spotifyAlbums, spotifyLibrary, moods, albumYears }) : null;
if (lastfmSync && process.env.LASTFM_SYNC !== 'off') lastfmSync.start();
// Weekly inbox: checked hourly, built when the last batch is over 7 days old.
// Off when INBOX_RECS=off (test servers too, since each batch calls Claude).
const inbox = recs ? createInbox({ db, claude, lastfm, recs }) : null;
if (inbox && process.env.INBOX_RECS !== 'off') inbox.start();

const app = express();
// Railway terminates HTTPS at its proxy; trust it so req.secure and req.ip are right.
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '10kb' }));

// Public endpoints
app.get('/api/health', async (req, res) => {
  const database = await db.check();
  const healthy = database === 'ok' || database === 'unconfigured';
  res.status(healthy ? 200 : 503).json({ status: healthy ? 'ok' : 'degraded', database });
});
app.post('/api/auth/login', auth.login);
app.post('/api/auth/logout', auth.logout);
app.get('/api/auth/session', (req, res) => {
  if (!auth.isAuthenticated(req)) return res.status(401).json({ authenticated: false });
  res.json({ authenticated: true, lastfmUsername: config.lastfmUsername });
});

// Everything else under /api needs the session cookie.
app.use('/api', auth.requireAuth);
app.use('/api/albums', albumsRouter({ lastfm }));
app.use('/api/report', reportRouter({ lastfm, claude }));

// Shelf features need the database.
function requireDb(req, res, next) {
  if (!db.configured) return res.status(503).json({ error: 'Database not configured' });
  next();
}
// A write that could move a synced shelf (or the library): sync in ~10 s.
app.use(['/api/shelf', '/api/log', '/api/collection', '/api/tags', '/api/shelves', '/api/recs', '/api/albums'], (req, res, next) => {
  if (req.method !== 'GET' && spotifySync) {
    res.on('finish', () => { if (res.statusCode < 400) spotifySync.markDirty(); });
  }
  next();
});
app.use('/api/search', requireDb, searchRouter({ shelf }));
app.use('/api/shelf', requireDb, shelfRouter({ db, shelf, tags, lastfmSync, writeups, spotifyAlbums, spotifyLibrary, moods }));
app.use('/api/collection', requireDb, collectionRouter({ db }));
app.use('/api/lastfm', requireDb, lastfmRouter({ lastfmSync }));
// Album pages by id; GET /api/albums itself (the Last.fm chart) is answered above.
app.use('/api/albums', requireDb, albumPageRouter({ db, shelf, tags, recs, writeups, everyone, albumLookup, spotifyAlbums, spotify, moods }));
app.use('/api/recs', requireDb, recsRouter({ recs }));
app.use('/api/inbox', requireDb, inboxRouter({ inbox }));
app.use('/api/log', requireDb, logRouter({ shelf, reviewStats }));
app.use('/api/pile', requireDb, pileRouter({ pile }));
app.use('/api/rate', requireDb, rateRouter({ ratePass }));
app.use('/api/tags', requireDb, tagsRouter({ tags }));
app.use('/api/shelves', requireDb, savedShelvesRouter({ savedShelves }));
app.use('/api/spotify', requireDb, spotifyRouter({ user: spotifyUser, sync: spotifySync, library: spotifyLibrary, redirectUri: config.spotifyRedirectUri }));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Serve the React client build in production. The bundle holds no data; the
// client shows the login screen until /api/auth/session succeeds.
const clientDist = path.join(__dirname, '..', 'client', 'dist');
app.use(express.static(clientDist));
app.get('/{*path}', (req, res) => {
  res.sendFile(path.join(clientDist, 'index.html'));
});

app.listen(config.port, () => {
  console.log(`Server running on port ${config.port} (model: ${config.claudeModel}, database: ${db.configured ? 'configured' : 'not configured'}, Spotify: ${spotify.configured ? 'configured' : 'not configured'})`);
  if (db.configured) checkSchema();
});

// Says plainly at startup whether the tables exist, and if not, why (a
// migration that never ran vs. migration history without the tables).
async function checkSchema() {
  try {
    const { rows } = await db.query(
      `SELECT to_regclass('public.shelf_entries') IS NOT NULL AS has_tables,
              to_regclass('public.pgmigrations') IS NOT NULL AS has_history,
              current_database() AS database`,
    );
    const { has_tables: hasTables, has_history: hasHistory, database } = rows[0];
    if (hasTables) {
      console.log(`Database "${database}": tables present`);
      return;
    }
    let applied = 0;
    if (hasHistory) applied = (await db.query('SELECT count(*)::int AS n FROM pgmigrations')).rows[0].n;
    console.error(
      `Database "${database}" has no app tables. ` +
      (hasHistory
        ? `Its migration history lists ${applied} applied migration(s), so migrate skips them; the history is stale.`
        : 'No migration has ever run against it: the migrate step did not run, or ran against another database.'),
    );
  } catch (error) {
    console.error('Database check failed:', error.message);
  }
}
