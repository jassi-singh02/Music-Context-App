const express = require('express');
const path = require('path');

const { loadConfig } = require('./lib/config');
const { createLastfmClient } = require('./lib/lastfm');
const { createClaudeClient } = require('./lib/claude');
const { createDb } = require('./lib/db');
const { createAuth } = require('./lib/auth');

const albumsRouter = require('./routes/albums');
const contextRouter = require('./routes/context');
const reportRouter = require('./routes/report');

const config = loadConfig();
const lastfm = createLastfmClient({ apiKey: config.lastfmApiKey, username: config.lastfmUsername });
const claude = createClaudeClient({ apiKey: config.anthropicApiKey, model: config.claudeModel });
const db = createDb(config.databaseUrl);
const auth = createAuth({ password: config.appPassword, secret: config.sessionSecret });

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
app.use('/api/context', contextRouter({ claude }));
app.use('/api/report', reportRouter({ lastfm, claude }));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Serve the React client build in production. The bundle holds no data; the
// client shows the login screen until /api/auth/session succeeds.
const clientDist = path.join(__dirname, '..', 'client', 'dist');
app.use(express.static(clientDist));
app.get('/{*path}', (req, res) => {
  res.sendFile(path.join(clientDist, 'index.html'));
});

app.listen(config.port, () => {
  console.log(`Server running on port ${config.port} (model: ${config.claudeModel}, database: ${db.configured ? 'configured' : 'not configured'})`);
});
