// Your Spotify login (Phase 3, S3): the Authorization Code flow, used only
// for playlists and the library. The catalogue keeps the app's own key
// (spotify.js); both share one transport pause.
//
// The refresh token is kept as plain text in spotify_account (one row).
// Spotify may hand back a new one on refresh: it replaces the old, which stops
// working. The login lasts 180 days from authorizing, refreshes included; after
// that (or if you revoke the app) Spotify answers invalid_grant and the status
// becomes expired until you reconnect.
const { createTransport, readJson, basicAuth, ACCOUNTS } = require('./spotify');
const { UpstreamError } = require('./http');

const AUTHORIZE = 'https://accounts.spotify.com/authorize';
// Only what the features use (the Developer Policy asks for no more).
const SCOPES = ['playlist-modify-private', 'playlist-read-private', 'user-library-read', 'user-library-modify'];
const LOGIN_DAYS = 180;
const WARN_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

class SpotifyDisconnectedError extends Error {
  constructor(status = 'disconnected') {
    super(status === 'expired' ? 'Your Spotify login has run out. Reconnect Spotify.' : 'Spotify isn’t connected.');
    this.name = 'SpotifyDisconnectedError';
    this.accountStatus = status;
  }
}

// Forgets every Spotify id that belongs to your account: playlists and
// library saves. The playlists themselves stay in Spotify.
async function clearUserData(client) {
  await client.query('DELETE FROM shelf_playlists');
  await client.query('DELETE FROM spotify_library');
}

function createSpotifyUser({ db, clientId, clientSecret, gate, fetchImpl = fetch, sleep, now = Date.now }) {
  const configured = Boolean(clientId && clientSecret);
  const transport = createTransport({ fetchImpl, sleep, now, gate });
  let cached = null; // { value, expiresAt }
  let skipStored = false; // after a 401, don't trust the stored access token either

  async function account(client = db) {
    return (await client.query('SELECT * FROM spotify_account WHERE id = 1')).rows[0];
  }

  function authorizeUrl({ state, redirectUri }) {
    const params = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: redirectUri,
      scope: SCOPES.join(' '),
      state,
    });
    return `${AUTHORIZE}?${params}`;
  }

  async function tokenRequest(params) {
    const response = await transport.request(ACCOUNTS, {
      method: 'POST',
      headers: { Authorization: basicAuth(clientId, clientSecret), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params).toString(),
    });
    return { response, body: await readJson(response) };
  }

  const expiresAt = body => new Date(now() + (Number(body.expires_in) || 3600) * 1000);

  // The callback's code → tokens, your profile, and the stored login. A
  // different Spotify account from the last one starts with no playlists.
  async function connect({ code, redirectUri }) {
    if (!configured) throw new UpstreamError('Spotify is not configured');
    const { response, body } = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri });
    if (!response.ok || !body?.access_token || !body?.refresh_token) {
      throw new UpstreamError(`Spotify login responded ${response.status}`, { status: response.status, body });
    }
    const token = { value: body.access_token, expiresAt: expiresAt(body).getTime() };
    const me = await transport.call('GET', '/me', { auth: { token: async () => token.value, renew() {} } });
    await db.transaction(async client => {
      const before = await account(client);
      if (before.spotify_user_id && before.spotify_user_id !== me.id) await clearUserData(client);
      await client.query(
        `UPDATE spotify_account
            SET status = 'connected', refresh_token = $1, access_token = $2, access_expires_at = $3,
                spotify_user_id = $4, display_name = $5, authorized_at = now(), updated_at = now()
          WHERE id = 1`,
        [body.refresh_token, body.access_token, new Date(token.expiresAt), me.id, me.display_name || me.id],
      );
    });
    cached = token;
    skipStored = false;
    return { displayName: me.display_name || me.id };
  }

  async function markExpired() {
    cached = null;
    await db.query(
      `UPDATE spotify_account SET status = 'expired', access_token = NULL, access_expires_at = NULL, updated_at = now()
        WHERE id = 1 AND status = 'connected'`,
    );
  }

  async function userToken() {
    if (cached && cached.expiresAt > now() + 60_000) return cached.value;
    const row = await account();
    if (row.status !== 'connected' || !row.refresh_token) throw new SpotifyDisconnectedError(row.status);
    const stored = row.access_expires_at ? new Date(row.access_expires_at).getTime() : 0;
    if (!skipStored && row.access_token && stored > now() + 60_000) {
      cached = { value: row.access_token, expiresAt: stored };
      return cached.value;
    }
    const { response, body } = await tokenRequest({ grant_type: 'refresh_token', refresh_token: row.refresh_token });
    if (body?.error === 'invalid_grant') {
      await markExpired();
      throw new SpotifyDisconnectedError('expired');
    }
    if (!response.ok || !body?.access_token) {
      throw new UpstreamError(`Spotify token refresh responded ${response.status}`, { status: response.status, body });
    }
    const until = expiresAt(body);
    await db.query(
      `UPDATE spotify_account
          SET access_token = $1, access_expires_at = $2, refresh_token = COALESCE($3, refresh_token), updated_at = now()
        WHERE id = 1`,
      [body.access_token, until, body.refresh_token || null],
    );
    cached = { value: body.access_token, expiresAt: until.getTime() };
    skipStored = false;
    return cached.value;
  }

  const auth = {
    token: userToken,
    renew() {
      cached = null;
      skipStored = true;
    },
  };

  // A Web API call with your login.
  function api(method, path, options = {}) {
    return transport.call(method, path, { ...options, auth });
  }

  async function status() {
    const row = await account();
    const connected = row.status === 'connected';
    const loginEnds = row.authorized_at ? new Date(new Date(row.authorized_at).getTime() + LOGIN_DAYS * DAY_MS) : null;
    const paused = gate.until();
    return {
      configured,
      status: row.status,
      connected,
      displayName: row.status === 'disconnected' ? null : row.display_name,
      loginEnds: loginEnds?.toISOString() ?? null,
      endingSoon: Boolean(connected && loginEnds && loginEnds.getTime() - now() < WARN_DAYS * DAY_MS),
      pausedUntil: paused ? new Date(paused).toISOString() : null,
      backfilledAt: row.backfilled_at ?? null,
    };
  }

  // Forget the login and every playlist and library id now.
  async function disconnect() {
    await db.transaction(async client => {
      await clearUserData(client);
      await client.query(
        `UPDATE spotify_account
            SET status = 'disconnected', refresh_token = NULL, access_token = NULL, access_expires_at = NULL,
                spotify_user_id = NULL, display_name = NULL, authorized_at = NULL, backfilled_at = NULL, updated_at = now()
          WHERE id = 1`,
      );
    });
    cached = null;
  }

  async function isConnected() {
    return (await account()).status === 'connected';
  }

  return { configured, authorizeUrl, connect, api, status, disconnect, isConnected };
}

module.exports = { createSpotifyUser, SpotifyDisconnectedError, SCOPES, LOGIN_DAYS, WARN_DAYS };
