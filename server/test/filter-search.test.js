const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = () => import(pathToFileURL(path.join(__dirname, '../../shared/filter-search.mjs')).href);
const option = (text, count = 1, extra = {}) => ({ value: text, text, count, ...extra });
const texts = matches => matches.map(m => m.option.text);

test('spaces, hyphens, case and accents don’t matter', async () => {
  const { matchOptions } = await load();
  const options = [option('Lo-fi'), option('Hip-hop'), option('Björk'), option('Sigur Rós')];
  for (const q of ['lo fi', 'lofi', 'LO-FI', ' lo-fi ']) assert.deepEqual(texts(matchOptions(q, options)), ['Lo-fi'], q);
  assert.deepEqual(texts(matchOptions('hip hop', options)), ['Hip-hop']);
  assert.deepEqual(texts(matchOptions('bjork', options)), ['Björk']);
  assert.deepEqual(texts(matchOptions('ros', options)), ['Sigur Rós'], 'the start of a later word');
});

test('names in other scripts match', async () => {
  const { matchOptions } = await load();
  const options = [option('ალექსანდრე ბასილაია'), option('Жанна Агузарова'), option('ਗੁਰਬਾਣੀ'), option('坂本龍一')];
  assert.deepEqual(texts(matchOptions('ბასილ', options)), ['ალექსანდრე ბასილაია']);
  assert.deepEqual(texts(matchOptions('агуз', options)), ['Жанна Агузарова']);
  assert.deepEqual(texts(matchOptions('ਗੁਰ', options)), ['ਗੁਰਬਾਣੀ']);
  assert.deepEqual(texts(matchOptions('龍一', options)), ['坂本龍一']);
});

test('closest first: whole name, start, later word, inside a word', async () => {
  const { matchOptions } = await load();
  const options = [option('Britpop', 90), option('Dream pop', 50), option('Pop rock', 5), option('Pop', 1)];
  assert.deepEqual(texts(matchOptions('pop', options)), ['Pop', 'Pop rock', 'Dream pop', 'Britpop']);
});

test('equal matches: most albums, then A–Z; empty ones last', async () => {
  const { matchOptions } = await load();
  const options = [option('Warner', 2), option('Warp', 11), option('Wax', 2), option('Wa', 0)];
  assert.deepEqual(texts(matchOptions('wa', options)), ['Warp', 'Warner', 'Wax', 'Wa']);
});

test('decades and other spellings', async () => {
  const { matchOptions } = await load();
  assert.deepEqual(texts(matchOptions('90s', [option('1990s'), option('1980s')])), ['1990s']);
  const countries = [option('United Kingdom', 47, { also: ['GB', 'UK'] }), option('Ukraine', 1, { also: ['UA'] })];
  assert.deepEqual(texts(matchOptions('uk', countries)), ['United Kingdom', 'Ukraine']);
});

test('nothing typed, or only punctuation, matches nothing', async () => {
  const { matchOptions, searchFilters } = await load();
  for (const q of ['', '  ', '-', '…', null, undefined]) assert.deepEqual(matchOptions(q, [option('Pop')]), []);
  assert.deepEqual(searchFilters('', [{ key: 'style', label: 'Style', options: [option('Pop')] }]), []);
});

test('across filters: the best match’s filter first, then page order', async () => {
  const { searchFilters } = await load();
  const groups = [
    { key: 'style', label: 'Style', options: [option('Time warp'), option('Ambient')] },
    { key: 'label', label: 'Label', options: [option('Warp', 11)] },
    { key: 'artist', label: 'Artist', options: [option('Warpaint', 1), option('Brian Eno')] },
  ];
  assert.deepEqual(searchFilters('warp', groups).map(g => g.key), ['label', 'artist', 'style']);
  const tied = [{ key: 'a', label: 'A', options: [option('Pop')] }, { key: 'b', label: 'B', options: [option('Pop', 9)] }];
  assert.deepEqual(searchFilters('pop', tied).map(g => g.key), ['a', 'b']);
});

test('a filter with only empty matches comes after ones you can pick', async () => {
  const { searchFilters } = await load();
  const groups = [
    { key: 'style', label: 'Style', options: [option('Warp', 0)] },
    { key: 'artist', label: 'Artist', options: [option('Warpaint', 1)] },
  ];
  assert.deepEqual(searchFilters('warp', groups).map(g => g.key), ['artist', 'style']);
});

test('each filter lists a few and says how many more', async () => {
  const { searchFilters } = await load();
  const options = Array.from({ length: 8 }, (_, i) => option(`Pop ${i}`));
  const [group] = searchFilters('pop', [{ key: 'style', label: 'Style', options }], { perGroup: 5 });
  assert.equal(group.options.length, 5);
  assert.equal(group.more, 3);
});
