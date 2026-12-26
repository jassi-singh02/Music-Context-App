const test = require('node:test');
const assert = require('node:assert/strict');
const { toCollectionAlbum } = require('../lib/collection');
const { membershipFrom, syncableShelves, loadRules, createShelfMembership } = require('../lib/shelf-membership');

const NOW = new Date('2026-12-25T12:00:00Z');
const daysAgo = d => new Date(NOW.getTime() - d * 86_400_000).toISOString();

// Database rows, turned into albums by the server's own toCollectionAlbum.
function row(id, overrides = {}) {
  return {
    entry_id: id * 10, id, artist: `Artist ${id}`, title: `Album ${id}`, year: 1990 + id, cover_url: null,
    country: 'US', label: null, verified: true, spotify_id: null, spotify_match: null,
    added_at: daysAgo(100 + id), queued_at: null, top_shelf_position: null, source_type: 'manual',
    plays: 0, track_count: 10, full_listens: 0, rating: null, log_count: 0, last_logged_on: null,
    reviewed: false, last_reviewed_on: null, last_played_at: null, distinct_tracks: null,
    wikipedia_genres: ['jazz'], musicbrainz_genres: [], tags: [],
    ...overrides,
  };
}

const ROWS = [
  row(1, { queued_at: daysAgo(3), added_at: daysAgo(3) }),
  row(2, { queued_at: daysAgo(1), added_at: daysAgo(1), tags: [{ id: 7, name: 'car', taggedAt: daysAgo(1) }] }),
  row(3, { top_shelf_position: 1, rating: '9.5', plays: 400, last_played_at: daysAgo(300), distinct_tracks: 10 }),
  row(4, { top_shelf_position: 0, rating: '8', plays: 120, last_played_at: daysAgo(5), distinct_tracks: 3,
    reviewed: true, last_reviewed_on: '2026-11-02', tags: [{ id: 7, name: 'car', taggedAt: daysAgo(40) }] }),
  row(5, { plays: 60, last_played_at: daysAgo(400), distinct_tracks: 2, wikipedia_genres: ['ambient'],
    tags: [{ id: 7, name: 'car', taggedAt: daysAgo(10) }] }),
  row(6, { reviewed: true, last_reviewed_on: '2026-12-20', rating: '7', wikipedia_genres: ['ambient'] }),
];

function collection({ scrobblesReady = true } = {}) {
  return {
    albums: ROWS.map(toCollectionAlbum),
    savedShelves: [
      { id: 12, name: 'car', filters: { tag: ['7'] }, sort: 'tagged', style: 'ledge' },
      { id: 13, name: 'Jazz, rated', filters: { style: ['jazz'], rated: ['rated'] }, sort: 'rating', style: 'spines' },
    ],
    scrobblesReady,
  };
}

const ids = membership => membership.albums.map(a => a.id);

test('built-in shelves: membership and order', async () => {
  const rules = await loadRules();
  const c = collection();
  assert.deepEqual(ids(membershipFrom(rules, c, 'queue', NOW)), [2, 1], 'newest queued first');
  assert.deepEqual(ids(membershipFrom(rules, c, 'top', NOW)), [4, 3], 'your order');
  assert.deepEqual(ids(membershipFrom(rules, c, 'recent', NOW)), [2, 1], 'added in 30 days, newest first');
  assert.deepEqual(ids(membershipFrom(rules, c, 'rated', NOW)), [3, 4, 6], 'highest first');
  assert.deepEqual(ids(membershipFrom(rules, c, 'reviewed', NOW)), [6, 4], 'newest review first');
  assert.deepEqual(ids(membershipFrom(rules, c, 'stale', NOW)), [3, 5], '50+ plays, nothing in 6 months, most played first');
  assert.deepEqual(ids(membershipFrom(rules, c, 'partial', NOW)), [4, 5], '30+ plays, under half the tracks');
  assert.equal(membershipFrom(rules, c, 'queue', NOW).title, 'Queue');
});

test('saved shelves: their rules, their sort, their name', async () => {
  const rules = await loadRules();
  const c = collection();
  const car = membershipFrom(rules, c, 'saved:12', NOW);
  assert.equal(car.title, 'car');
  assert.deepEqual(ids(car), [2, 5, 4], 'Recently tagged, by when the album got the tag');
  assert.deepEqual(ids(membershipFrom(rules, c, 'saved:13', NOW)), [3, 4], 'jazz and rated, highest rating first');
});

test('style shelves and unknown keys have no membership', async () => {
  const rules = await loadRules();
  const c = collection();
  assert.equal(membershipFrom(rules, c, 'style:jazz', NOW), null);
  assert.equal(membershipFrom(rules, c, 'saved:99', NOW), null);
  assert.equal(membershipFrom(rules, c, 'nonsense', NOW), null);
});

test('scrobble shelves are empty until the scrobble history is in', async () => {
  const rules = await loadRules();
  const c = collection({ scrobblesReady: false });
  assert.deepEqual(membershipFrom(rules, c, 'stale', NOW).albums, []);
  assert.deepEqual(membershipFrom(rules, c, 'partial', NOW).albums, []);
  const listed = syncableShelves(rules, c);
  assert.equal(listed.find(s => s.key === 'stale').available, false);
  assert.equal(listed.find(s => s.key === 'queue').available, true);
});

test('syncable shelves: page order, saved shelves after Queue, no style shelves', async () => {
  const rules = await loadRules();
  const listed = syncableShelves(rules, collection());
  assert.deepEqual(listed.map(s => s.key), ['top', 'queue', 'saved:12', 'saved:13', 'recent', 'rated', 'reviewed', 'stale', 'partial']);
  assert.deepEqual(listed.filter(s => !s.builtIn).map(s => s.title), ['car', 'Jazz, rated']);
});

test('parity: the server lists exactly what the Collection page shows on each shelf', async () => {
  const rules = await loadRules();
  const c = collection();
  // What the page renders: the shared buildShelves over the same albums.
  const page = rules.buildShelves(c.albums, {
    scrobblesReady: c.scrobblesReady,
    saved: c.savedShelves.map(rules.savedShelfRules),
    now: NOW,
  });
  let compared = 0;
  for (const { shelf, items } of page) {
    if (!rules.isSyncableKey(shelf.id)) continue;
    assert.deepEqual(ids(membershipFrom(rules, c, shelf.id, NOW)), items.map(a => a.id), shelf.id);
    compared += 1;
  }
  assert.equal(compared, 9);
});

test('createShelfMembership reads the Collection once for several shelves', async () => {
  let reads = 0;
  const c = collection();
  const rowsBySql = sql => {
    if (sql.includes('AS entry_id')) {
      reads += 1;
      return ROWS;
    }
    if (sql.includes('FROM saved_shelves')) return c.savedShelves;
    return [{ scrobbles_backfilled_at: daysAgo(1) }];
  };
  const db = { query: async sql => ({ rows: rowsBySql(sql) }) };
  const many = await createShelfMembership({ db }).albumsForMany(['queue', 'saved:12', 'style:jazz'], { now: NOW });
  assert.equal(reads, 1);
  assert.deepEqual(ids(many.queue), [2, 1]);
  assert.deepEqual(ids(many['saved:12']), [2, 5, 4]);
  assert.equal(many['style:jazz'], null);
});
