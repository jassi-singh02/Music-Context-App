const express = require('express');
const path = require('path');

const { loadConfig } = require('./lib/config');
const { createLastfmClient } = require('./lib/lastfm');
const { createClaudeClient } = require('./lib/claude');
const { createDb } = require('./lib/db');
const { createAuth } = require('./lib/auth');
const { createConsole } = require('./lib/console');

const config = loadConfig();
const db = createDb(config.databaseUrl);
const auth = createAuth({ password: config.appPassword, secret: config.sessionSecret });
const musicConsole = createConsole({
  config,
  db,
  lastfm: createLastfmClient({ apiKey: config.lastfmApiKey, username: config.lastfmUsername }),
  makeClaude: onUsage => createClaudeClient({ apiKey: config.anthropicApiKey, model: config.claudeModel, onUsage }),
});
musicConsole.start();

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
app.use('/api', musicConsole.router);
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Serve the React client build in production. The bundle holds no data; the
// client shows the login screen until /api/auth/session succeeds.
const clientDist = path.join(__dirname, '..', 'client', 'dist');
app.use(express.static(clientDist));
app.get('/{*path}', (req, res) => {
  res.sendFile(path.join(clientDist, 'index.html'));
});

app.listen(config.port, () => {
  console.log(`Server running on port ${config.port} (model: ${config.claudeModel}, database: ${db.configured ? 'configured' : 'not configured'}, Spotify: ${musicConsole.spotifyConfigured ? 'configured' : 'not configured'})`);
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
