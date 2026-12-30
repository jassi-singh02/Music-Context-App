const test = require('node:test');
const assert = require('node:assert/strict');
const { onlyOne, dateOf, plainWords } = require('../lib/writeups/wikidata');
const { pickMaster } = require('../lib/writeups/discogs');
const { confirmedYear } = require('../lib/album-years');
const { genreChain } = require('../lib/writeups/derive');
const { isBusy } = require('../lib/writeups/wikimedia');

// A fresh client with Wikidata stubbed: entities by id, and what each search finds.
function client(t, { entities, search }) {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const searches = [];
  globalThis.fetch = async input => {
    const params = new URL(input).searchParams;
    if (params.get('action') === 'query') {
      searches.push(params.get('srsearch'));
      return Response.json({ query: { search: search(params.get('srsearch')).map(title => ({ title })) } });
    }
    return Response.json({ entities: Object.fromEntries(params.get('ids').split('|').map(id => [id, entities[id]])) });
  };
  delete require.cache[require.resolve('../lib/writeups/wikidata')];
  return { wikidata: require('../lib/writeups/wikidata'), searches };
}

const link = id => ({ rank: 'normal', mainsnak: { datavalue: { value: { id } } } });
const entity = (id, label, { type = 'Q482994', performer, enwiki } = {}) => ({
  id, labels: { en: { value: label } }, aliases: {},
  claims: { P31: [link(type)], ...(performer && { P175: [link(performer)] }) },
  sitelinks: enwiki ? { enwiki: { title: enwiki } } : {},
});
const slowdive = entity('Q1', 'Slowdive');

test('an album is found by an id both sides know, without comparing names', async t => {
  const { wikidata, searches } = client(t, {
    entities: { Q5: entity('Q5', 'A title spelled another way') },
    search: q => (q === 'haswbstatement:P2723=302127' ? ['Q5'] : []),
  });
  assert.equal((await wikidata.findAlbum({ artist: 'x', title: 'y', deezerId: '302127' })).id, 'Q5');
  assert.equal(searches.length, 1);
});

test('by name, the title and performer must both match, and a single or song is never the album', async t => {
  const { wikidata } = client(t, {
    entities: {
      Q1: slowdive, Q2: entity('Q2', 'Someone Else'),
      Q10: entity('Q10', 'Souvlaki', { performer: 'Q1', type: 'Q134556' }),
      Q11: entity('Q11', 'Souvlaki', { performer: 'Q2' }),
      Q12: entity('Q12', 'Souvlaki', { performer: 'Q1' }),
    },
    search: () => ['Q10', 'Q11', 'Q12'],
  });
  assert.equal((await wikidata.findAlbum({ artist: 'Slowdive', title: 'Souvlaki (Deluxe Edition)' })).id, 'Q12');
  assert.equal(await wikidata.findAlbum({ artist: 'Slowdive', title: 'Pygmalion' }), null);
});

test('several albums of one name are not guessed between', () => {
  const blue = { sitelinks: { enwiki: {} } };
  const green = { sitelinks: { enwiki: {} } };
  assert.equal(onlyOne([blue, green]), null);
  assert.equal(onlyOne([blue, { sitelinks: {} }]), blue);
  assert.equal(onlyOne([]), null);
});

test('dates keep only the precision they have; search punctuation is dropped', () => {
  const time = '+1991-06-03T00:00:00Z';
  assert.deepEqual([9, 10, 11, 7].map(precision => dateOf({ time, precision })), ['1991', '1991-06', '1991-06-03', null]);
  assert.equal(plainWords('Hail to the Thief: "Live" -demo'), 'Hail to the Thief Live demo');
});

test('Discogs by name: an exact match only, the copy most people own', () => {
  const results = [
    { id: 1, title: 'Lou Reed - Transformer', community: { have: 40 } },
    { id: 2, title: 'Lou Reed (2) - Transformer', community: { have: 90000 } },
    { id: 3, title: 'Lou Reed - Transformer Live', community: { have: 99999 } },
  ];
  assert.equal(pickMaster(results, 'Lou Reed', 'Transformer'), '2');
  assert.equal(pickMaster(results, 'Lou Reed', 'Berlin'), null);
});

test('Wikidata’s date and stand-in genres count only when nothing better has any', () => {
  assert.deepEqual(confirmedYear({ musicbrainzDate: '1993-05', wikidataDate: '1994' }), { year: 1993, source: 'musicbrainz' });
  assert.deepEqual(confirmedYear({ wikidataDate: '1994-01-01' }), { year: 1994, source: 'wikipedia' });
  assert.deepEqual(genreChain({ musicbrainz: ['shoegaze'], other: ['Alternative'] }).genres, ['shoegaze']);
  assert.deepEqual(genreChain({ other: ['Hip Hop'] }).genres, ['hip-hop']);
});

test('only a passing refusal is worth another try', () => {
  assert.equal(isBusy({ status: 429 }), true);
  assert.equal(isBusy({ code: 'cirrussearch-too-busy-error' }), true);
  assert.equal(isBusy({ status: 404 }), false);
  assert.equal(isBusy({ code: 'missingtitle' }), false);
});
