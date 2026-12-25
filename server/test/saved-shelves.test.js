const test = require('node:test');
const assert = require('node:assert/strict');
const { canonicalFilters, sameRules, parseShelfInput, isPinOf } = require('../lib/saved-shelves');
const { ValidationError } = require('../lib/shelf-rules');

test('rules compare in canonical form: key order, value order, repeats and empty lists ignored', () => {
  assert.deepEqual(canonicalFilters({ decade: ['1990s', '1970s', '1970s'], tag: ['9'], style: [] }), { tag: ['9'], decade: ['1970s', '1990s'] });
  assert.ok(sameRules({ tag: ['9', '3'], rated: ['rated'] }, { rated: ['rated'], tag: ['3', '9'], country: [] }));
  assert.ok(!sameRules({ tag: ['9'] }, { tag: ['9'], rated: ['rated'] }));
});

test('a new shelf needs a name, known filters with values, and a known sort', () => {
  assert.deepEqual(parseShelfInput({ name: '  car  ·  70s ', filters: { tag: ['9'], decade: ['1970s'] }, sort: 'tagged' }),
    { name: 'car · 70s', filters: { tag: ['9'], decade: ['1970s'] }, sort: 'tagged', style: 'ledge' });
  assert.equal(parseShelfInput({ name: 'x', filters: { rated: ['rated'] } }).sort, 'added');
  assert.throws(() => parseShelfInput({ name: 'x', filters: {} }), ValidationError);
  assert.throws(() => parseShelfInput({ name: 'x', filters: { tag: [] } }), ValidationError);
  assert.throws(() => parseShelfInput({ name: 'x', filters: { mood: ['sad'] } }), ValidationError);
  assert.throws(() => parseShelfInput({ name: 'x', filters: { tag: ['car'] } }), ValidationError);
  assert.throws(() => parseShelfInput({ name: 'x', filters: { tag: ['9'] }, sort: 'random' }), ValidationError);
  assert.throws(() => parseShelfInput({ name: '   ', filters: { tag: ['9'] } }), ValidationError);
  assert.throws(() => parseShelfInput({ name: 'x'.repeat(61), filters: { tag: ['9'] } }), ValidationError);
  assert.deepEqual(parseShelfInput({ sort: 'plays' }, { partial: true }), { sort: 'plays' });
  assert.throws(() => parseShelfInput({}, { partial: true }), ValidationError);
});

test('a shelf is drawn as a ledge unless it asks for spines', () => {
  assert.equal(parseShelfInput({ name: 'x', filters: { rated: ['rated'] } }).style, 'ledge');
  assert.equal(parseShelfInput({ name: 'x', filters: { rated: ['rated'] }, style: 'spines' }).style, 'spines');
  assert.deepEqual(parseShelfInput({ style: 'spines' }, { partial: true }), { style: 'spines' });
  assert.throws(() => parseShelfInput({ style: 'crate' }, { partial: true }), ValidationError);
});

test('a pinned tag is a shelf whose only rule is that tag', () => {
  assert.ok(isPinOf({ tag: ['9'] }, 9));
  assert.ok(!isPinOf({ tag: ['9', '3'] }, 9));
  assert.ok(!isPinOf({ tag: ['9'], rated: ['rated'] }, 9));
});
