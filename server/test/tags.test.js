const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanTagName, tagKey, editDistance, closestTag, parseTagNames } = require('../lib/tags');
const { ValidationError } = require('../lib/shelf-rules');

test('spellings of one tag share a key', () => {
  const keys = ['Lo-Fi', 'lo fi', 'lofi', 'LO_FI', 'lo.fi', 'Lo–Fi'].map(tagKey);
  assert.equal(new Set(keys).size, 1);
  assert.equal(tagKey('lofi'), 'lofi');
  assert.equal(tagKey("Rock 'n' Roll"), tagKey('rocknroll'));
  assert.equal(tagKey('Rock’n’roll'), 'rocknroll');
});

test('accents go from Latin letters only; symbols and emoji stay', () => {
  assert.equal(tagKey('Café'), tagKey('cafe'));
  assert.equal(tagKey('Müde'), 'mude');
  assert.equal(tagKey('が'), 'が');
  assert.notEqual(tagKey('が'), tagKey('か'));
  assert.equal(tagKey('R&B'), 'r&b');
  assert.notEqual(tagKey('R&B'), tagKey('RB'));
  assert.equal(tagKey('🚗 car'), '🚗car');
  assert.notEqual(tagKey('🚗 car'), tagKey('car'));
});

test('tag names are trimmed, collapsed, capped and never empty', () => {
  assert.equal(cleanTagName('  late   night  '), 'late night');
  assert.equal(cleanTagName('🌧️'), '🌧️');
  assert.throws(() => cleanTagName('   '), ValidationError);
  assert.throws(() => cleanTagName('-_.'), ValidationError);
  assert.throws(() => cleanTagName('a, b'), ValidationError);
  assert.throws(() => cleanTagName(7), ValidationError);
  assert.equal(cleanTagName('x'.repeat(40)).length, 40);
  assert.throws(() => cleanTagName('x'.repeat(41)), ValidationError);
});

test('Collect tags: commas split, repeats by key dropped, first spelling kept', () => {
  assert.deepEqual(parseTagNames(['car, sad', 'Lo-Fi', 'lofi', '', 'Car']), ['car', 'sad', 'Lo-Fi']);
  assert.deepEqual(parseTagNames(undefined), []);
  assert.throws(() => parseTagNames('car'), ValidationError);
  assert.throws(() => parseTagNames([' , ', 3]), ValidationError);
  assert.throws(() => parseTagNames(Array.from({ length: 21 }, (_, i) => `t${i}`)), ValidationError);
});

test('edit distance counts code points', () => {
  assert.equal(editDistance('sadder', 'sader'), 1);
  assert.equal(editDistance('kitten', 'sitting'), 3);
  assert.equal(editDistance('🚗car', '🚙car'), 1);
});

test('typo check: close keys suggest, short or different ones do not', () => {
  const tags = ['sadder', 'car', 'late night', 'jazz'].map((name, id) => ({ id, name, key: tagKey(name) }));
  assert.equal(closestTag(tagKey('sader'), tags)?.name, 'sadder');
  assert.equal(closestTag(tagKey('late nigt'), tags)?.name, 'late night');
  assert.equal(closestTag(tagKey('cars'), tags), null); // "car" is 3 characters: too short to guess
  assert.equal(closestTag(tagKey('mad'), tags), null);
  assert.equal(closestTag(tagKey('Sadder'), tags), null); // same key: the same tag, not a typo
  assert.equal(closestTag(tagKey('happier'), tags), null);
  assert.equal(closestTag(tagKey('jazzy'), tags)?.name, 'jazz'); // only a prompt: "jazzy" can still be created
});
