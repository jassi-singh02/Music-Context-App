// All environment-derived settings live here. Required values are checked once
// at startup so a missing secret fails loudly instead of at the first request.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const REQUIRED = ['LASTFM_API_KEY', 'ANTHROPIC_API_KEY', 'LASTFM_USERNAME', 'APP_PASSWORD', 'SESSION_SECRET'];
const MIN_SECRET_LENGTH = 32;

function loadConfig(env = process.env) {
  const missing = REQUIRED.filter(name => !env[name]);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}. See server/.env.example.`);
  }
  if (env.SESSION_SECRET.length < MIN_SECRET_LENGTH) {
    throw new Error(`SESSION_SECRET must be at least ${MIN_SECRET_LENGTH} characters.`);
  }

  return {
    port: Number(env.PORT) || 3001,
    lastfmApiKey: env.LASTFM_API_KEY,
    lastfmUsername: env.LASTFM_USERNAME,
    anthropicApiKey: env.ANTHROPIC_API_KEY,
    claudeModel: env.CLAUDE_MODEL || 'claude-sonnet-5-5',
    // Optional: without it the Context tab skips Discogs quietly.
    discogsToken: env.DISCOGS_TOKEN || null,
    appPassword: env.APP_PASSWORD,
    sessionSecret: env.SESSION_SECRET,
    // Optional until the database exists; /api/health reports its state.
    databaseUrl: env.DATABASE_URL || null,
  };
}

module.exports = { loadConfig };
