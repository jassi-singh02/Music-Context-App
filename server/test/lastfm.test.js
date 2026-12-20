const test = require('node:test');
const assert = require('node:assert/strict');
const { createLastfmClient } = require('../lib/lastfm');

function stubFetch(t, { status = 200, body }) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    calls.push(String(url));
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  });
  return calls;
}

const client = createLastfmClient({ apiKey: 'KEY', username: 'someone' });

test('returns the album array and uses the configured username', async t => {
  const calls = stubFetch(t, { body: { topalbums: { album: [{ name: 'A' }, { name: 'B' }] } } });
  const albums = await client.getTopAlbums('7day', 10);
  assert.deepEqual(albums.map(a => a.name), ['A', 'B']);
  const url = new URL(calls[0]);
  assert.equal(url.searchParams.get('user'), 'someone');
  assert.equal(url.searchParams.get('limit'), '10');
});

test('wraps a single album object in an array', async t => {
  stubFetch(t, { body: { topalbums: { album: { name: 'Only' } } } });
  assert.deepEqual(await client.getTopAlbums('overall', 5), [{ name: 'Only' }]);
});

test('surfaces Last.fm error messages on HTTP errors', async t => {
  stubFetch(t, { status: 404, body: { error: 6, message: 'User not found' } });
  await assert.rejects(client.getTopAlbums('7day', 10), /Last\.fm: User not found/);
});

test('rejects an invalid period without calling Last.fm', async t => {
  const calls = stubFetch(t, { body: {} });
  await assert.rejects(client.getTopAlbums('1week', 10), /Invalid period/);
  assert.equal(calls.length, 0);
});

test('library pages keep the largest real https cover and drop placeholders', async t => {
  stubFetch(t, { body: { topalbums: { '@attr': { totalPages: '1' }, album: [
    { name: 'A', playcount: '5', artist: { name: 'X' }, image: [{ size: 'small', '#text': 'https://img/s.jpg' }, { size: 'extralarge', '#text': 'https://img/xl.jpg' }] },
    { name: 'B', playcount: '3', artist: { name: 'X' }, image: [{ size: 'extralarge', '#text': 'https://lastfm.freetls.fastly.net/i/u/300x300/2a96cbd8b46e442fc41c2b86b821562f.png' }] },
    { name: 'C', playcount: '2', artist: { name: 'X' }, image: [{ size: 'extralarge', '#text': 'http://insecure/c.jpg' }] },
    { name: 'D', playcount: '1', artist: { name: 'X' }, image: [{ size: 'extralarge', '#text': '' }] },
  ] } } });
  const { albums } = await client.getLibraryPage(1);
  assert.deepEqual(albums.map(a => a.imageUrl), ['https://img/xl.jpg', null, null, null]);
});
