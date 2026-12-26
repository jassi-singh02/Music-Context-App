// The mood map's geometry (shared/mood-map.mjs).
const test = require('node:test');
const assert = require('node:assert/strict');

const map = import('../../shared/mood-map.mjs');
const album = (id, energy, valence) => ({ id, mood: energy === null ? null : { energy, valence } });
const SIZE = { width: 1240, height: 700 };

// A repeatable spread of scores, crowded towards the dark side like a real collection.
function crowd(n) {
  let seed = 7;
  const next = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  return Array.from({ length: n }, (_, i) => album(i, Math.round(100 * (next() + next()) / 2), Math.round(100 * next() * next() ** 0.3)));
}
const overlaps = (places, size) => places.flatMap((a, i) => places.slice(i + 1).filter(b => Math.abs(a.x - b.x) < size - 0.5 && Math.abs(a.y - b.y) < size - 0.5));

test('nine areas, loudest row first, that fill the map without gaps', async () => {
  const { AREAS, areaBox } = await map;
  assert.deepEqual(AREAS.map(a => a.key).slice(0, 4), ['loud-dark', 'loud-mixed', 'loud-bright', 'steady-dark']);
  const boxes = AREAS.map(a => areaBox(a, SIZE));
  const total = boxes.reduce((sum, b) => sum + b.width * b.height, 0);
  assert.ok(Math.abs(total - SIZE.width * SIZE.height) < 1);
  assert.equal(boxes[0].left, 0);
  assert.equal(boxes[0].top, 0);
});

test('every cover stays inside the area its words name', async () => {
  const { AREAS, areaBox, areaOf, placeCovers } = await map;
  const { size, places } = placeCovers(crowd(230), SIZE);
  assert.equal(places.length, 230);
  for (const p of places) {
    assert.equal(p.area, areaOf(p.album));
    const box = areaBox(AREAS.find(a => a.key === p.area), SIZE);
    assert.ok(p.x - size / 2 >= box.left && p.x + size / 2 <= box.left + box.width + 0.01, `x of ${p.album.id}`);
    assert.ok(p.y - size / 2 >= box.top && p.y + size / 2 <= box.top + box.height + 0.01, `y of ${p.album.id}`);
  }
});

test('covers don’t overlap, even for albums with the same scores', async () => {
  const { placeCovers } = await map;
  for (const albums of [crowd(230), crowd(400), crowd(60), Array.from({ length: 25 }, (_, i) => album(i, 30, 30))]) {
    const { size, places } = placeCovers(albums, SIZE);
    assert.deepEqual(overlaps(places, size), []);
  }
});

test('a lone cover sits at its exact score', async () => {
  const { placeCovers } = await map;
  const { places: [p] } = placeCovers([album(1, 50, 20)], SIZE);
  assert.ok(Math.abs(p.x - 0.2 * SIZE.width) < 0.01 && Math.abs(p.y - 0.5 * SIZE.height) < 0.01);
});

test('zoomed in, one area fills the map and its covers grow', async () => {
  const { placeCovers } = await map;
  const albums = crowd(230);
  const whole = placeCovers(albums, SIZE);
  const zoomed = placeCovers(albums, { ...SIZE, zoom: 'steady-dark', maxSize: 88 });
  assert.equal(zoomed.places.length, whole.places.filter(p => p.area === 'steady-dark').length);
  assert.ok(zoomed.size > whole.size);
  assert.deepEqual(overlaps(zoomed.places, zoomed.size), []);
});

test('albums without scores aren’t placed; an empty map is fine', async () => {
  const { placeCovers } = await map;
  assert.deepEqual(placeCovers([album(1, null)], SIZE).places, []);
  assert.deepEqual(placeCovers([], SIZE).places, []);
});
