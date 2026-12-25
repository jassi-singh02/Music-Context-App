const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanRecs, rankWeight, rank, buildPrompt } = require('../lib/recs');

test('unheard albums rank first; more than 10 full listens is filtered out', () => {
  assert.equal(rankWeight({ plays: null, fullListens: null }), 1);
  assert.equal(rankWeight({ plays: 0, fullListens: 0 }), 1);
  assert.equal(rankWeight({ plays: 7, fullListens: 0 }), 0.8);
  assert.equal(rankWeight({ plays: 7, fullListens: null }), 0.8);
  assert.ok(Math.abs(rankWeight({ plays: 30, fullListens: 3 }) - 0.2) < 1e-9);
  assert.equal(rankWeight({ plays: 300, fullListens: 11 }), null);
});

test('ties keep source order', () => {
  const ranked = rank([
    { id: 'claude-1', weight: 0.8 }, { id: 'claude-2', weight: 1 }, { id: 'lastfm-1', weight: 1 }, { id: 'claude-3', weight: 0.3 },
  ]);
  assert.deepEqual(ranked.map(c => c.id), ['claude-2', 'lastfm-1', 'claude-1', 'claude-3']);
});

test('model output is cleaned defensively', () => {
  const recs = cleanRecs({
    recs: [
      { artist: ' MF DOOM ', title: 'MM..FOOD', reason: 'Same rapper.' },
      { artist: 'MF DOOM', title: 'MM..Food (Remastered)', reason: 'dupe edition' },
      { artist: '', title: 'No artist' },
      { artist: 'Madlib', title: 42 },
      { artist: 'MF DOOM & Madlib', title: 'Madvillainy 2', reason: 'Skip this one; see next.' },
      { artist: 'Pakistan Nusrat', title: 'placeholder', reason: 'placeholder' },
      { artist: 'Real', title: 'No Reason', reason: '  ' },
      'junk',
    ],
  });
  assert.deepEqual(recs, [{ artist: 'MF DOOM', title: 'MM..FOOD', reason: 'Same rapper.', source: 'claude' }]);
  assert.deepEqual(cleanRecs(null), []);
  assert.deepEqual(cleanRecs({ recs: 'nope' }), []);
});

test('prompt lists not-my-taste albums as negatives', () => {
  const prompt = buildPrompt({ artist: 'Madvillain', title: 'Madvillainy', year: 2004 }, { genres: ['hip-hop'] }, [{ artist: 'X', title: 'Y' }]);
  assert.match(prompt, /Seed album: Madvillain - Madvillainy \(2004\)/);
  assert.match(prompt, /- X - Y/);
});

test('a top-up prompt lists what this album already recommended', () => {
  const prompt = buildPrompt({ artist: 'Madvillain', title: 'Madvillainy' }, null, [], [{ artist: 'MF DOOM', title: 'Mm..Food' }]);
  assert.match(prompt, /Already recommended from this album \(do not repeat these\):\n- MF DOOM - Mm\.\.Food/);
  assert.doesNotMatch(buildPrompt({ artist: 'A', title: 'B' }, null, []), /Already recommended/);
});

test('R6f: a card stays until × clears it', () => {
  const { isShown } = require('../lib/recs');
  const now = new Date('2026-12-24T12:00:00Z');
  assert.equal(isShown({ feedback: 'pending', cleared_at: null }, now), true);
  assert.equal(isShown({ feedback: 'saved', cleared_at: null }, now), true, 'added cards stay');
  assert.equal(isShown({ feedback: 'saved', cleared_at: now }, now), false);
  assert.equal(isShown({ feedback: 'dismissed', cleared_at: now }, now), false);
  assert.equal(isShown({ feedback: 'not_my_taste', cleared_at: null }, now), false);
  assert.equal(isShown({ feedback: 'heard', cleared_at: null }, now), false);
  assert.equal(isShown({ feedback: 'later', cleared_at: null, snooze_until: '2026-12-30T00:00:00Z' }, now), false);
  assert.equal(isShown({ feedback: 'later', cleared_at: null, snooze_until: '2026-12-01T00:00:00Z' }, now), true, 'a snooze that is up comes back');
});

test('R6f: rating needs a thumb; the note is optional and capped', () => {
  const { parseVerdict } = require('../lib/recs');
  assert.deepEqual(parseVerdict({ verdict: 'up' }), { verdict: 'up', note: null });
  assert.deepEqual(parseVerdict({ verdict: 'down', note: '  too   polished\nfor me  ' }), { verdict: 'down', note: 'too polished\nfor me' });
  assert.deepEqual(parseVerdict({ verdict: 'up', note: '   ' }), { verdict: 'up', note: null });
  assert.equal(parseVerdict({ verdict: 'up', note: 'é'.repeat(500) }).note.length, 500);
  for (const bad of [{}, { verdict: 'meh' }, { verdict: 1 }, null, { verdict: 'up', note: 5 }, { verdict: 'up', note: 'x'.repeat(501) }]) {
    assert.throws(() => parseVerdict(bad), /verdict|note/);
  }
});
