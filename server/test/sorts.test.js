// Browse all's sorts (shared/shelf-rules.mjs), both ways round, and the
// server's own copy of the filter and sort names.
const test = require('node:test');
const assert = require('node:assert/strict');
const saved = require('../lib/saved-shelves');

const rules = import('../../shared/shelf-rules.mjs');

const album = (id, over = {}) => ({
  id, title: `T${id}`, artist: `A${id}`, plays: null, addedAt: '2026-01-01T00:00:00Z', year: null, rating: null, logCount: 0,
  lastLoggedOn: null, lastPlayedAt: null, tags: [], styles: [], label: null, country: null, ...over,
});
const ids = (list, compare) => [...list].sort(compare).map(a => a.id);

test('the server knows the same filters and sorts as Browse all', async () => {
  const { FACET_KEYS, SORTS } = await rules;
  assert.deepEqual([...saved.FILTER_KEYS].sort(), [...FACET_KEYS].sort());
  assert.deepEqual([...saved.SORTS].sort(), SORTS.map(([key]) => key).sort());
});

test('a shelf can be saved in a reversed sort; anything else unknown is refused', () => {
  const filters = { rated: ['rated'] };
  assert.equal(saved.parseShelfInput({ name: 'x', filters, sort: '-year' }).sort, '-year');
  for (const sort of ['--year', '-', '-random', 'Year', 7, ['year']]) {
    assert.throws(() => saved.parseShelfInput({ name: 'x', filters, sort }));
  }
});

test('albums missing a value go last both ways round', async () => {
  const { comparatorFor } = await rules;
  const cases = {
    year: [1970, 1999], plays: [3, 50], rating: [5, 9], label: ['4AD', 'warp'], style: ['ambient', 'Techno'], country: ['DE', 'GB'],
    lastPlayedAt: ['2020-01-01T00:00:00Z', '2026-01-01T00:00:00Z'],
  };
  for (const [field, [low, high]] of Object.entries(cases)) {
    const sort = field === 'lastPlayedAt' ? 'lastListened' : field;
    const value = v => (field === 'style' ? { styles: [v] } : { [field]: v });
    const list = [album(1), album(2, value(low)), album(3, value(high))];
    const down = ['year', 'plays', 'rating', 'lastListened'].includes(sort);
    assert.deepEqual(ids(list, comparatorFor(sort)), down ? [3, 2, 1] : [2, 3, 1], sort);
    assert.deepEqual(ids(list, comparatorFor(`-${sort}`)), down ? [2, 3, 1] : [3, 2, 1], `-${sort}`);
  }
});

test('0 plays or logs is a value, not a missing one', async () => {
  const { comparatorFor } = await rules;
  const list = [album(1, { plays: null, logCount: 2 }), album(2, { plays: 0 }), album(3, { plays: 9, logCount: 1 })];
  assert.deepEqual(ids(list, comparatorFor('-plays')), [2, 3, 1]);
  assert.deepEqual(ids(list, comparatorFor('-logged')), [2, 3, 1]);
});

test('ties stay in artist order both ways, and "The" is skipped', async () => {
  const { comparatorFor } = await rules;
  const list = [
    album(1, { artist: 'Wire', title: 'Pink Flag', year: 1977 }),
    album(2, { artist: 'The Clash', title: 'The Clash', year: 1977 }),
    album(3, { artist: 'David Bowie', title: 'Low', year: 1977 }),
    album(4, { artist: 'David Bowie', title: '"Heroes"', year: 1977 }),
  ];
  assert.deepEqual(ids(list, comparatorFor('year')), [2, 4, 3, 1]);
  assert.deepEqual(ids(list, comparatorFor('-year')), [2, 4, 3, 1]);
  assert.deepEqual(ids(list, comparatorFor('artist')), [2, 4, 3, 1]);
  assert.deepEqual(ids(list, comparatorFor('-artist')), [1, 4, 3, 2]);
  assert.deepEqual(ids(list, comparatorFor('title')).slice(1), [2, 3, 1]);
});

test('an unknown sort falls back to most played', async () => {
  const { comparatorFor } = await rules;
  const list = [album(1, { plays: 1 }), album(2, { plays: 5 })];
  for (const sort of ['nope', '-nope', undefined, null]) assert.deepEqual(ids(list, comparatorFor(sort)), [2, 1]);
});

test('sorts are named, reversed and pointed the right way', async () => {
  const { sortName, reverseSort, sortsDown, isSort } = await rules;
  assert.equal(sortName('-year'), 'Year, oldest first');
  assert.equal(reverseSort('year'), '-year');
  assert.equal(reverseSort('-year'), 'year');
  assert.deepEqual(['year', '-year', 'artist', '-artist'].map(sortsDown), [true, false, false, true]);
  assert.ok(isSort('-label') && !isSort('--label') && !isSort(null));
});
