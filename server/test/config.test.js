const test = require('node:test');
const assert = require('node:assert/strict');
const { loadConfig } = require('../lib/config');

const base = {
  LASTFM_API_KEY: 'k', ANTHROPIC_API_KEY: 'k', LASTFM_USERNAME: 'u', APP_PASSWORD: 'p',
  SESSION_SECRET: 'x'.repeat(32),
};

test('the Listened pile threshold defaults to 50 and accepts a whole number', () => {
  assert.equal(loadConfig(base).listenedPileMinPlays, 50);
  assert.equal(loadConfig({ ...base, LISTENED_PILE_MIN_PLAYS: '20' }).listenedPileMinPlays, 20);
});

test('a bad Listened pile threshold fails at startup', () => {
  for (const value of ['0', '-3', '2.5', 'lots']) {
    assert.throws(() => loadConfig({ ...base, LISTENED_PILE_MIN_PLAYS: value }), /LISTENED_PILE_MIN_PLAYS/);
  }
});
