// The demo's web app: who the visitor is, their private copy, and the client.
const crypto = require('node:crypto');
const path = require('node:path');
const express = require('express');
const { DemoLimitError } = require('./copies');

const COOKIE = 'mc_demo';
const COOKIE_AGE_MS = 24 * 60 * 60 * 1000;
const NAME = 'Demo listener';

function createDemoApp({ copies, secret, clientDist = path.join(__dirname, '..', '..', 'client', 'dist') }) {
  const sign = id => crypto.createHmac('sha256', secret).update(`demo:${id}`).digest('base64url');

  function visitorId(req) {
    const pair = (req.headers.cookie || '').split(';').map(p => p.trim()).find(p => p.startsWith(`${COOKIE}=`));
    const [id, signature = ''] = (pair ?? '').slice(COOKIE.length + 1).split('.');
    if (!id) return null;
    const expected = Buffer.from(sign(id));
    const actual = Buffer.from(signature);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual) ? id : null;
  }

  function remember(req, res, id) {
    res.cookie(COOKIE, `${id}.${sign(id)}`, { httpOnly: true, secure: req.secure, sameSite: 'lax', maxAge: COOKIE_AGE_MS, path: '/' });
  }

  const handle = fn => async (req, res, next) => {
    try {
      await fn(req, res, next);
    } catch (error) {
      if (error instanceof DemoLimitError) return res.status(429).json({ error: error.message });
      console.error('Demo:', error);
      if (!res.headersSent) res.status(503).json({ error: 'The demo is busy. Try again in a moment.' });
    }
  };

  const app = express();
  app.set('trust proxy', 1); // Railway's proxy, for req.ip and req.secure
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10kb' }));

  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
  app.get('/api/auth/session', handle(async (req, res) => {
    const id = visitorId(req);
    if (!id || !(await copies.get(id))) return res.status(401).json({ authenticated: false, demo: true });
    res.json({ authenticated: true, demo: true, lastfmUsername: NAME });
  }));

  // "Try the demo": a new copy, or the one this browser already has.
  app.post('/api/demo/start', handle(async (req, res) => {
    const current = visitorId(req);
    if (current && await copies.get(current)) return res.json({ started: true });
    remember(req, res, await copies.create(req.ip));
    res.status(201).json({ started: true });
  }));
  // "Start over": the new copy first, so a refusal leaves the old one in place.
  app.post('/api/demo/reset', handle(async (req, res) => {
    const old = visitorId(req);
    remember(req, res, await copies.create(req.ip));
    if (old) copies.remove(old).catch(error => console.error('Demo copy (remove):', error.message));
    res.status(201).json({ started: true });
  }));
  app.post('/api/auth/logout', handle(async (req, res) => {
    const id = visitorId(req);
    res.clearCookie(COOKIE, { path: '/' });
    if (id) copies.remove(id).catch(error => console.error('Demo copy (remove):', error.message));
    res.json({ authenticated: false });
  }));

  app.use('/api', handle(async (req, res, next) => {
    const id = visitorId(req);
    const visitor = id && await copies.get(id, { write: req.method !== 'GET' });
    if (!visitor) return res.status(401).json({ error: 'This demo has ended. Start a new one.', demo: true });
    visitor(req, res, next);
  }));
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  app.use(express.static(clientDist));
  app.get('/{*path}', (req, res) => res.sendFile(path.join(clientDist, 'index.html')));
  return app;
}

module.exports = { createDemoApp };
