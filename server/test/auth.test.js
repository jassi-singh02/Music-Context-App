const test = require('node:test');
const assert = require('node:assert/strict');
const { createToken, verifyToken, passwordMatches, SESSION_MAX_AGE_MS } = require('../lib/auth');

const SECRET = 'a'.repeat(32);

test('a fresh token verifies and returns its issue time', () => {
  const now = Date.now();
  assert.equal(verifyToken(createToken(SECRET, now), SECRET, now), now);
});

test('a token signed with another secret is rejected', () => {
  assert.equal(verifyToken(createToken('b'.repeat(32)), SECRET), null);
});

test('a tampered token is rejected', () => {
  const [, signature] = createToken(SECRET, 1000).split('.');
  assert.equal(verifyToken(`2000.${signature}`, SECRET, 3000), null);
});

test('an expired token is rejected', () => {
  const issued = Date.now() - SESSION_MAX_AGE_MS - 1;
  assert.equal(verifyToken(createToken(SECRET, issued), SECRET), null);
});

test('malformed tokens are rejected', () => {
  for (const token of [null, undefined, '', 'abc', 'a.b.c', '.sig']) {
    assert.equal(verifyToken(token, SECRET), null);
  }
});

test('password comparison', () => {
  assert.equal(passwordMatches('hunter2', 'hunter2'), true);
  assert.equal(passwordMatches('hunter3', 'hunter2'), false);
  assert.equal(passwordMatches(undefined, 'hunter2'), false);
});
