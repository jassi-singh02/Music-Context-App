// Reviews' filters, sorts and counts (shared/review-filters.mjs), which run
// in the browser.
const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../../shared/review-filters.mjs');

let id = 0;
const entry = (listenedOn, title, artist, year, rating = null, note = null, albumId = title.length) => ({
  id: ++id, listenedOn, rating, note, createdAt: `${listenedOn}T10:00:${String(id).padStart(2, '0')}`, albumId,
  album: { title, artist, year, coverUrl: null },
});

const ENTRIES = [
  entry('2026-12-20', 'Trans-Europe Express', 'Kraftwerk', 1977, 7.5, 'Best on headphones'),
  entry('2026-12-04', 'Heaven or Las Vegas', 'Cocteau Twins', 1990, 9.5),
  entry('2026-11-02', 'Quebec', 'Ween', 2003, null, 'very cool'),
  entry('2026-11-01', 'loveless', 'My Bloody Valentine', 1991, 10),
  entry('2025-03-15', 'Computer World', 'Kraftwerk', 1981, 8),
];

test('review filters: read from the address, tidied, and written back with only what differs', async () => {
  const { readFilters, filterSearch, emptyFilters } = await load();
  const f = readFilters(new URLSearchParams('from=2026-12&to=2026-11&rmin=9.5&rmax=7&unrated=1&artist=Ween&artist=Ween&rel=1994-1988&title=+Que+&sort=-rating'));
  assert.equal(f.from, '2026-11');
  assert.equal(f.to, '2026-12');
  assert.equal(f.rmin, 7);
  assert.equal(f.rmax, 9.5);
  assert.equal(f.unrated, true);
  assert.deepEqual(f.artists, ['Ween']);
  assert.deepEqual(f.rel, [1988, 1994]);
  assert.equal(f.title, 'Que');
  assert.equal(f.sort, '-rating');
  assert.equal(filterSearch(f).toString(), 'from=2026-11&to=2026-12&rmin=7&rmax=9.5&unrated=1&artist=Ween&rel=1988-1994&title=Que&sort=-rating');

  // The whole scale is no filter, and "unrated" means nothing without one.
  const whole = readFilters(new URLSearchParams('rmin=0.5&rmax=10&unrated=1&from=2026-13&rmin=7.3&sort=random&rel=88-94'));
  assert.deepEqual(whole, emptyFilters());
  assert.equal(filterSearch(whole).toString(), '');
  // One month is from and to at once.
  assert.equal(filterSearch(readFilters(new URLSearchParams('to=2026-11'))).toString(), 'from=2026-11');
});

test('review filters: each filter, and skip for "if I changed this one" counts', async () => {
  const { applyFilters, emptyFilters } = await load();
  const titles = f => applyFilters(ENTRIES, { ...emptyFilters(), ...f }).map(e => e.album.title);

  assert.equal(titles({}).length, 5);
  assert.deepEqual(titles({ from: '2026-11', to: '2026-11' }), ['Quebec', 'loveless']);
  assert.deepEqual(titles({ from: '2026-11', to: '2026-12' }).length, 4);
  assert.deepEqual(titles({ rmin: 7, rmax: 9.5 }), ['Trans-Europe Express', 'Heaven or Las Vegas', 'Computer World']);
  assert.deepEqual(titles({ rmin: 9, unrated: true }), ['Heaven or Las Vegas', 'Quebec', 'loveless']);
  assert.deepEqual(titles({ artists: ['Kraftwerk'] }), ['Trans-Europe Express', 'Computer World']);
  assert.deepEqual(titles({ rel: [1988, 1994] }), ['Heaven or Las Vegas', 'loveless']);
  assert.deepEqual(titles({ title: 'que' }), ['Quebec']);
  assert.deepEqual(titles({ title: 'trans europe' }), ['Trans-Europe Express']);
  assert.deepEqual(titles({ q: 'HEADPHONES' }), ['Trans-Europe Express']);

  const f = { ...emptyFilters(), artists: ['Kraftwerk'], from: '2026-12', to: '2026-12' };
  assert.equal(applyFilters(ENTRIES, f).length, 1);
  assert.equal(applyFilters(ENTRIES, f, 'artist').length, 2);
  assert.equal(applyFilters(ENTRIES, f, 'date').length, 2);
});

test('review filters: months, ratings, release years and artists, counted', async () => {
  const { monthCounts, ratingCounts, yearCounts, releaseSpan, artistOptions } = await load();
  const months = monthCounts(ENTRIES);
  assert.deepEqual(months.map(r => r.year), [2026, 2025]);
  assert.equal(months[0].counts[10], 2);
  assert.equal(months[0].counts[11], 2);
  assert.equal(months[1].counts[2], 1);
  assert.deepEqual(monthCounts([]), []);
  // A year with nothing logged still gets a row, so the calendar has no gaps.
  assert.deepEqual(monthCounts([ENTRIES[0], entry('2023-01-01', 'x', 'y', 2000)]).map(r => r.year), [2026, 2025, 2024, 2023]);

  const r = ratingCounts(ENTRIES);
  assert.equal(r.unrated, 1);
  assert.equal(r.counts[19], 1); // 10
  assert.equal(r.counts[14], 1); // 7.5

  assert.deepEqual(releaseSpan(ENTRIES), [1977, 2003]);
  const years = yearCounts(ENTRIES, 1977, 2003);
  assert.equal(years.length, 27);
  assert.equal(years[0], 1);
  assert.equal(years[1990 - 1977], 1);

  const options = artistOptions(ENTRIES, ENTRIES.slice(0, 2));
  assert.deepEqual(options.slice(0, 2).map(o => [o.text, o.count]), [['Cocteau Twins', 1], ['Kraftwerk', 1]]);
  assert.equal(options.length, 4);
  assert.equal(options.find(o => o.text === 'Ween').count, 0);
});

test('review filters: in numbers, for what the list shows', async () => {
  const { numbers } = await load();
  assert.deepEqual(numbers(ENTRIES), {
    listens: 5, albums: 5, withNotes: 2, highest: { albumId: ENTRIES[3].albumId, title: 'loveless', rating: 10 },
  });
  assert.deepEqual(numbers([]), { listens: 0, albums: 0, withNotes: 0, highest: null });
});

test('review sorts: each column both ways, missing values last, ties newest first; same-day rows merge', async () => {
  const { sortEntries, groupEntries, reverseReviewSort, reviewSortName } = await load();
  const titles = sort => sortEntries(ENTRIES, sort).map(e => e.album.title);
  assert.deepEqual(titles('listened'), ENTRIES.map(e => e.album.title));
  assert.deepEqual(titles('-listened'), ENTRIES.map(e => e.album.title).reverse());
  assert.deepEqual(titles('title'), ['Computer World', 'Heaven or Las Vegas', 'loveless', 'Quebec', 'Trans-Europe Express']);
  assert.deepEqual(titles('rating').slice(-1), ['Quebec']);
  assert.deepEqual(titles('-rating'), ['Trans-Europe Express', 'Computer World', 'Heaven or Las Vegas', 'loveless', 'Quebec']);
  assert.deepEqual(titles('released')[0], 'Quebec');
  assert.deepEqual(titles('-released')[0], 'Trans-Europe Express');
  assert.deepEqual(titles('artist')[0], 'Heaven or Las Vegas');
  assert.equal(reverseReviewSort('rating'), '-rating');
  assert.equal(reviewSortName('-listened'), 'Oldest first');

  const day = [entry('2026-12-01', 'A', 'x', 2000, 8, null, 1), entry('2026-12-01', 'A', 'x', 2000, null, 'again', 1), entry('2026-12-01', 'B', 'x', 2000, null, null, 2)];
  assert.deepEqual(groupEntries(day).map(g => g.entries.length), [2, 1]);
});
