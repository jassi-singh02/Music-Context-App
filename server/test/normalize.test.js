const test = require('node:test');
const assert = require('node:assert/strict');
const { stripEdition, toKey, spotifySearchUrl } = require('../lib/normalize');

test('stripEdition removes edition suffixes', () => {
  assert.equal(stripEdition('Trans-Europe Express (2009 Remaster)'), 'Trans-Europe Express');
  assert.equal(stripEdition('Heaven or Las Vegas (Remastered)'), 'Heaven or Las Vegas');
  assert.equal(stripEdition('Obaa Sima (Anniversary Remaster)'), 'Obaa Sima');
  assert.equal(stripEdition('OK Computer - Deluxe Edition'), 'OK Computer');
  assert.equal(stripEdition('Selected Ambient Works Volume II (Expanded Edition) [Remastered]'), 'Selected Ambient Works Volume II');
});

test('stripEdition keeps titles whose brackets are part of the name', () => {
  assert.equal(stripEdition('Substrata + Man with a Movie Camera'), 'Substrata + Man with a Movie Camera');
  assert.equal(stripEdition('(What\'s the Story) Morning Glory?'), '(What\'s the Story) Morning Glory?');
  assert.equal(stripEdition('Shahen-Shah (Real World Gold)'), 'Shahen-Shah (Real World Gold)');
  assert.equal(stripEdition('Live at the Apollo'), 'Live at the Apollo');
});

test('toKey normalizes case, accents and punctuation but keeps non-Latin letters', () => {
  assert.equal(toKey('Selected Ambient Works 85–92'), toKey('Selected Ambient Works 85-92'));
  assert.equal(toKey('Sigur Rós'), 'sigur ros');
  assert.equal(toKey('Simon & Garfunkel'), toKey('Simon and Garfunkel'));
  assert.equal(toKey('Жанна Агузарова и Браво'), 'жанна агузарова и браво');
  assert.equal(toKey('  eye/spy/skinwalker '), 'eye spy skinwalker');
});

test('spotifySearchUrl encodes artist and title', () => {
  assert.equal(spotifySearchUrl('Mdou Moctar', 'Afrique Victime'), 'https://open.spotify.com/search/Mdou%20Moctar%20Afrique%20Victime');
});

test('a bare "(Complete)" is an edition, a longer title with "Complete" is not', () => {
  assert.equal(stripEdition('Operation: Doomsday (Complete)'), 'Operation: Doomsday');
  assert.equal(stripEdition('Amadeus (The Complete Soundtrack Recording)'), 'Amadeus (The Complete Soundtrack Recording)');
});
