// Your Spotify connection, synced shelves and library saves (Phase 3, S3).
// Everything here sits behind the app's own login, the callback included.
const crypto = require('crypto');
const express = require('express');
const { UpstreamError } = require('../lib/http');
const { SpotifyPausedError } = require('../lib/spotify');
const { SpotifyDisconnectedError } = require('../lib/spotify-user');

const STATE_COOKIE = 'mc_spotify_state';
const STATE_MAX_AGE_MS = 10 * 60 * 1000;
const SHELF_KEY = /^(?:[a-z]{1,12}|saved:\d{1,12})$/;

function readCookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const index = part.indexOf('=');
    if (index !== -1 && part.slice(0, index).trim() === name) return decodeURIComponent(part.slice(index + 1).trim());
  }
  return null;
}

function sameText(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

// Where Spotify sends you back: SPOTIFY_REDIRECT_URI, else this host's
// callback. Locally that's http://127.0.0.1:5173/… through Vite's proxy, so
// open the app at 127.0.0.1 (Spotify refuses localhost).
function redirectUriFor(req, configured) {
  return configured || `${req.protocol}://${req.get('host')}/api/spotify/callback`;
}

function handle(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      if (error instanceof SpotifyDisconnectedError) return res.status(409).json({ error: error.message, status: error.accountStatus });
      if (error instanceof SpotifyPausedError) {
        return res.status(503).json({ error: `Spotify asked the app to wait until ${new Date(error.until).toLocaleString('en-US')}.` });
      }
      if (error instanceof UpstreamError) {
        console.error('Spotify (upstream):', error.message);
        return res.status(502).json({ error: 'Couldn’t reach Spotify. Try again in a moment.' });
      }
      console.error('Spotify:', error);
      res.status(500).json({ error: 'Something went wrong' });
    }
  };
}

function spotifyRouter({ user, sync, library, redirectUri = null }) {
  const router = express.Router();

  router.get('/status', handle(async (req, res) => {
    const status = await user.status();
    res.json({ ...status, library: status.connected ? await library.counts() : null });
  }));

  // Connect: off to Spotify's consent page with a one-time state. While
  // Spotify has the app paused the callback's GET /me would fail, so say so
  // before sending you there.
  router.get('/login', handle(async (req, res) => {
    if (!user.configured) return res.status(503).json({ error: 'Spotify isn’t set up on the server' });
    if ((await user.status()).pausedUntil) return res.redirect('/?spotify=paused');
    const state = crypto.randomBytes(24).toString('base64url');
    res.cookie(STATE_COOKIE, state, {
      httpOnly: true, secure: req.secure, sameSite: 'lax', maxAge: STATE_MAX_AGE_MS, path: '/api/spotify',
    });
    res.redirect(user.authorizeUrl({ state, redirectUri: redirectUriFor(req, redirectUri) }));
  }));

  // Back from Spotify: ?code&state, or ?error=access_denied. Ends on the
  // Collection page with ?spotify=connected | denied | failed (| paused, from /login).
  router.get('/callback', async (req, res) => {
    const expected = readCookie(req, STATE_COOKIE);
    res.clearCookie(STATE_COOKIE, { path: '/api/spotify' });
    if (!sameText(expected, req.query.state)) return res.redirect('/?spotify=failed');
    if (req.query.error || typeof req.query.code !== 'string') return res.redirect('/?spotify=denied');
    try {
      await user.connect({ code: req.query.code, redirectUri: redirectUriFor(req, redirectUri) });
      sync.markDirty();
      res.redirect('/?spotify=connected');
    } catch (error) {
      console.error('Spotify login:', error.message);
      res.redirect('/?spotify=failed');
    }
  });

  // Disconnect: the login and every playlist and library id are forgotten.
  // Playlists and saved albums stay in Spotify.
  router.delete('/', handle(async (req, res) => {
    await user.disconnect();
    res.json(await user.status());
  }));

  router.get('/playlists', handle(async (req, res) => {
    res.json({ shelves: await sync.list() });
  }));

  function parseKey(req) {
    const key = String(req.params.key || '');
    return SHELF_KEY.test(key) ? key : null;
  }

  // { enabled: true | false }. Turning it on syncs right away.
  router.put('/playlists/:key', handle(async (req, res) => {
    const key = parseKey(req);
    if (!key || !(await sync.isSyncable(key))) return res.status(404).json({ error: 'That shelf can’t sync' });
    if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: 'enabled must be true or false' });
    res.json({ key, sync: await sync.setEnabled(key, req.body.enabled) });
  }));

  router.post('/playlists/:key/sync', handle(async (req, res) => {
    const key = parseKey(req);
    if (!key) return res.status(404).json({ error: 'That shelf can’t sync' });
    const current = await sync.entry(key);
    if (!current?.enabled) return res.status(409).json({ error: 'Sync is off for this shelf' });
    if (!(await user.isConnected())) throw new SpotifyDisconnectedError((await user.status()).status);
    res.json({ key, sync: await sync.syncNow(key) });
  }));

  // "Save my Collection to Spotify" (once; running it again is harmless).
  router.post('/library/backfill', handle(async (req, res) => {
    if (!(await user.isConnected())) throw new SpotifyDisconnectedError((await user.status()).status);
    const result = await library.backfill();
    sync.markDirty();
    res.json(result);
  }));

  return router;
}

module.exports = spotifyRouter;
module.exports.redirectUriFor = redirectUriFor;
