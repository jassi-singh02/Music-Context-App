const test = require('node:test');
const assert = require('node:assert/strict');

// A fresh client (its queue and kept artists are module state) with MusicBrainz stubbed.
function client(t, answer) {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const asked = [];
  globalThis.fetch = async input => {
    const url = new URL(input);
    asked.push(url);
    const { status = 200, body } = answer(url);
    return new Response(JSON.stringify(body ?? {}), { status });
  };
  delete require.cache[require.resolve('../lib/musicbrainz')];
  return { mb: require('../lib/musicbrainz'), asked };
}

const group = (artist, title, score, type = 'Album') => ({ id: `${artist}/${title}`, title, score, 'primary-type': type, 'artist-credit': [{ name: artist }] });

test('searches waiting together go out as one request, each album getting its own match', async t => {
  const { mb, asked } = client(t, () => ({
    body: { 'release-groups': [group('Thrice', 'Vheissu', 100), group('Someone Else', 'Souvlaki', 95), group('Slowdive', 'Souvlaki', 60), group('Radiohead', 'Kid A', 55)] },
  }));
  const found = await Promise.all([['Slowdive', 'Souvlaki'], ['Radiohead', 'Kid A'], ['Thrice', 'Vheissu']].map(([a, title]) => mb.findReleaseGroup(a, title)));
  assert.deepEqual(found.map(f => f.id), ['Slowdive/Souvlaki', 'Radiohead/Kid A', 'Thrice/Vheissu']);
  assert.equal(asked.length, 1);
});

test('an album the shared search has no exact match for is searched alone, by the usual rules', async t => {
  const { mb, asked } = client(t, url => ({
    body: { 'release-groups': url.searchParams.get('query').includes(' OR ') ? [group('Slowdive', 'Souvlaki', 100)] : [group('Sigur Rós', 'Takk...', 100)] },
  }));
  const [slowdive, sigur] = await Promise.all([mb.findReleaseGroup('Slowdive', 'Souvlaki'), mb.findReleaseGroup('Sigur Ros Band', 'Takk...')]);
  assert.equal(slowdive.id, 'Slowdive/Souvlaki');
  assert.equal(sigur.id, 'Sigur Rós/Takk...');
  assert.equal(asked.length, 2);
});

test('a lone search is unchanged: a low score is still no match', async t => {
  const { mb, asked } = client(t, () => ({ body: { 'release-groups': [group('Slowdive', 'Souvlaki', 60)] } }));
  assert.equal(await mb.findReleaseGroup('Slowdive', 'Souvlaki'), null);
  assert.equal(asked[0].searchParams.get('query'), 'releasegroup:"Souvlaki" AND artist:"Slowdive"');
});

test('country, links and other artists come from one artist request; a failed one is asked again', async t => {
  const mbid = 'a16371b9-7d36-497a-a9d4-42b0a0440c5e';
  let status = 404;
  const { mb, asked } = client(t, () => ({ status, body: { id: mbid, name: 'Slowdive', type: 'Group', country: 'GB', relations: [
    { type: 'wikidata', url: { resource: 'https://www.wikidata.org/wiki/Q1' } },
    { type: 'member of band', direction: 'backward', artist: { id: 'm1', name: 'Neil Halstead' } },
  ] } }));
  await assert.rejects(mb.getArtistCountry(mbid));
  status = 200;
  assert.equal(await mb.getArtistCountry(mbid), 'GB');
  assert.equal((await mb.getArtistDetails(mbid)).links.wikidata, 'Q1');
  assert.deepEqual((await mb.getArtistRelations(mbid)).relations.map(r => r.name), ['Neil Halstead']);
  assert.equal(asked.length, 2);
});
