// Single-password lock. A login sets a signed, httpOnly cookie holding only its
// issue time; no session store. Rotating SESSION_SECRET logs out every device.
const crypto = require('crypto');

const COOKIE_NAME = 'mc_session';
const SESSION_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000; // 90 days, rolling
const REFRESH_AFTER_MS = 24 * 60 * 60 * 1000; // re-issue at most once a day

const MAX_FAILED_LOGINS = 5;
const FAILED_LOGIN_WINDOW_MS = 15 * 60 * 1000;

function sign(value, secret) {
  return crypto.createHmac('sha256', secret).update(value).digest('base64url');
}

function createToken(secret, now = Date.now()) {
  const payload = String(now);
  return `${payload}.${sign(payload, secret)}`;
}

// Returns the token's issue time if it's authentic and unexpired, otherwise null.
function verifyToken(token, secret, now = Date.now()) {
  if (typeof token !== 'string') return null;
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra !== undefined) return null;

  const expected = Buffer.from(sign(payload, secret));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return null;

  const issuedAt = Number(payload);
  if (!Number.isFinite(issuedAt) || issuedAt > now || now - issuedAt > SESSION_MAX_AGE_MS) return null;
  return issuedAt;
}

function passwordMatches(candidate, actual) {
  if (typeof candidate !== 'string') return false;
  // Hash both so the comparison is constant-time regardless of length.
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(actual).digest();
  return crypto.timingSafeEqual(a, b);
}

function readCookie(req, name) {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) {
      return decodeURIComponent(part.slice(index + 1).trim());
    }
  }
  return null;
}

function createAuth({ password, secret }) {
  const failedLogins = new Map(); // ip -> { count, firstAt }

  function setSessionCookie(req, res) {
    res.cookie(COOKIE_NAME, createToken(secret), {
      httpOnly: true,
      secure: req.secure, // true behind Railway's HTTPS proxy (trust proxy is on)
      sameSite: 'lax',
      maxAge: SESSION_MAX_AGE_MS,
      path: '/',
    });
  }

  function isAuthenticated(req) {
    return verifyToken(readCookie(req, COOKIE_NAME), secret) !== null;
  }

  function requireAuth(req, res, next) {
    const issuedAt = verifyToken(readCookie(req, COOKIE_NAME), secret);
    if (issuedAt === null) {
      return res.status(401).json({ error: 'Not logged in' });
    }
    if (Date.now() - issuedAt > REFRESH_AFTER_MS) setSessionCookie(req, res);
    next();
  }

  function isLockedOut(ip, now = Date.now()) {
    const entry = failedLogins.get(ip);
    if (!entry) return false;
    if (now - entry.firstAt > FAILED_LOGIN_WINDOW_MS) {
      failedLogins.delete(ip);
      return false;
    }
    return entry.count >= MAX_FAILED_LOGINS;
  }

  function recordFailure(ip, now = Date.now()) {
    const entry = failedLogins.get(ip);
    if (!entry || now - entry.firstAt > FAILED_LOGIN_WINDOW_MS) {
      failedLogins.set(ip, { count: 1, firstAt: now });
    } else {
      entry.count += 1;
    }
  }

  function login(req, res) {
    if (isLockedOut(req.ip)) {
      return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
    }
    if (!passwordMatches(req.body?.password, password)) {
      recordFailure(req.ip);
      return res.status(401).json({ error: 'Wrong password' });
    }
    failedLogins.delete(req.ip);
    setSessionCookie(req, res);
    res.json({ authenticated: true });
  }

  function logout(req, res) {
    res.clearCookie(COOKIE_NAME, { path: '/' });
    res.json({ authenticated: false });
  }

  return { requireAuth, isAuthenticated, login, logout };
}

module.exports = { createAuth, createToken, verifyToken, passwordMatches, SESSION_MAX_AGE_MS };
