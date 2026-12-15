const test = require('node:test');
const assert = require('node:assert/strict');
const { parseModelJson, ModelOutputError } = require('../lib/parse-json');

test('parses clean JSON', () => {
  assert.deepEqual(parseModelJson('{"a":1}'), { a: 1 });
});

test('strips code fences', () => {
  assert.deepEqual(parseModelJson('```json\n{"a":1}\n```'), { a: 1 });
});

test('recovers JSON after a preamble', () => {
  assert.deepEqual(parseModelJson('Here you go: {"a":{"b":2}} hope that helps'), { a: { b: 2 } });
});

test('throws ModelOutputError on garbage, never returns raw text', () => {
  assert.throws(() => parseModelJson('not json at all'), ModelOutputError);
  assert.throws(() => parseModelJson(''), ModelOutputError);
  assert.throws(() => parseModelJson(undefined), ModelOutputError);
});
