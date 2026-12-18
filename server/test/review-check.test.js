const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanReviewCheck, urlKey } = require('../lib/review-check');
const { searchSources } = require('../lib/claude');
const { ModelOutputError } = require('../lib/parse-json');

const sources = [
  { url: 'https://www.allmusic.com/album/loveless-mw0000272104', title: 'Loveless' },
  { url: 'https://www.albumoftheyear.org/album/3671-my-bloody-valentine-loveless.php', title: 'AOTY' },
];

test('keeps only reviews whose URL came from a search, using the search URL', () => {
  const out = cleanReviewCheck({
    verdict: 'Acclaimed',
    summary: 'Critics agree. It changed guitar music. Some found it cold. A fourth sentence.',
    reviews: [
      { outlet: 'AllMusic', score: '5/5', url: 'https://allmusic.com/album/loveless-mw0000272104/', takeaway: 'A landmark. Really.' },
      { outlet: 'Pitchfork', score: '10/10', url: 'https://pitchfork.com/reviews/albums/invented/', takeaway: '' },
      { outlet: 'AOTY', score: null, url: 'https://www.albumoftheyear.org/album/3671-my-bloody-valentine-loveless.php#critics', takeaway: '' },
    ],
  }, sources);
  assert.equal(out.verdict, 'acclaimed');
  assert.equal(out.summary, 'Critics agree. It changed guitar music. Some found it cold.');
  assert.deepEqual(out.reviews.map(r => r.outlet), ['AllMusic', 'AOTY']);
  assert.equal(out.reviews[0].url, sources[0].url);
  assert.equal(out.reviews[0].site, 'allmusic.com');
  assert.equal(out.reviews[0].takeaway, 'A landmark.');
  assert.equal(out.reviews[1].score, null);
  assert.equal(out.reviews[1].takeaway, null);
});

test('drops unknown verdicts, non-http URLs and caps reviews at 5', () => {
  const many = Array.from({ length: 8 }, (_, i) => ({ url: `https://example.com/r${i}`, title: '' }));
  const out = cleanReviewCheck({
    verdict: 'masterpiece',
    summary: 'Fine.',
    reviews: [{ outlet: 'X', url: 'javascript:alert(1)' }, ...many.map((s, i) => ({ outlet: `O${i}`, url: s.url }))],
  }, many);
  assert.equal(out.verdict, null);
  assert.equal(out.reviews.length, 5);
  assert.equal(urlKey('javascript:alert(1)'), null);
});

test('long scores are cut at a word, not mid-word', () => {
  const out = cleanReviewCheck({
    summary: 'Fine.',
    reviews: [{ outlet: 'AOTY', score: 'Critic score 88/100, user score 92/100', url: sources[1].url }],
  }, sources);
  assert.equal(out.reviews[0].score, 'Critic score 88/100…');
});

test('an empty answer is a model error', () => {
  assert.throws(() => cleanReviewCheck({ summary: '', reviews: [] }, sources), ModelOutputError);
  assert.throws(() => cleanReviewCheck(null, sources), ModelOutputError);
});

test('searchSources collects search results and citations once each', () => {
  const found = searchSources([
    { type: 'web_search_tool_result', content: [{ type: 'web_search_result', url: 'https://a.com/1', title: 'A' }] },
    { type: 'web_search_tool_result', content: { type: 'web_search_tool_result_error', error_code: 'max_uses_exceeded' } },
    { type: 'text', text: 'x', citations: [{ url: 'https://a.com/1', title: 'A' }, { url: 'https://b.com/2', title: 'B' }] },
  ]);
  assert.deepEqual(found.map(s => s.url), ['https://a.com/1', 'https://b.com/2']);
});
