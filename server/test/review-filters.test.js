// Reviews' filters, sorts and counts (shared/review-filters.mjs), which run
// in the browser.
const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../../shared/review-filters.mjs');

let id = 0;
const log = (listenedOn, rating = null, note = null, createdAt = `${listenedOn}T12:00:00`) => ({ id: ++id, listenedOn, rating, note, createdAt });
// entries most recent first, as the server reads them.
const album = (title, artist, year, ...entries) => ({
  albumId: ++id, album: { title, artist, year, coverUrl: null },
  review: entries.find(e => e.rating !== null && e.note) ?? null,
  latest: entries.find(e => e.rating !== null) ?? null,
  listens: entries.map(e => e.listenedOn).filter(Boolean),
});

const TEE = album('Trans-Europe Express', 'Kraftwerk', 1977, log('2026-12-20', 7.5, 'Best on headphones'), log('2026-11-05'));
const HEAVEN = album('Heaven or Las Vegas', 'Cocteau Twins', 1990, log('2026-12-04', 9.5));
const QUEBEC = album('Quebec', 'Ween', 2003, log('2026-11-02', null, 'very cool')); // no rating
const LOVELESS = album('loveless', 'My Bloody Valentine', 1991, log('2026-12-10', 8), log('2026-11-01', 10, 'A wall'));
const WORLD = album('Computer World', 'Kraftwerk', 1981, log(null, 8, 'Numbers', '2025-03-15T12:00:00')); // undated
const ALBUMS = [TEE, HEAVEN, QUEBEC, LOVELESS, WORLD];
const names = list => list.map(a => a.album.title);

test('review filters: read from the address, tidied, and written back with only what differs', async () => {
  const { readFilters, filterSearch, emptyFilters } = await load();
  const f = readFilters(new URLSearchParams('all=1&from=2026-12&to=2026-11&rmin=9.5&rmax=7&artist=Ween&artist=Ween&rel=1994-1988&title=+Que+&sort=-rating'));
  assert.equal(f.all, true);
  assert.equal(f.from, '2026-11');
  assert.equal(f.to, '2026-12');
  assert.equal(f.rmin, 7);
  assert.equal(f.rmax, 9.5);
  assert.deepEqual(f.artists, ['Ween']);
  assert.deepEqual(f.rel, [1988, 1994]);
  assert.equal(f.title, 'Que');
  assert.equal(f.sort, '-rating');
  assert.equal(filterSearch(f).toString(), 'all=1&from=2026-11&to=2026-12&rmin=7&rmax=9.5&artist=Ween&rel=1988-1994&title=Que&sort=-rating');

  // The whole scale is no filter. The page opens on reviews only.
  const whole = readFilters(new URLSearchParams('rmin=0.5&rmax=10&unrated=1&from=2026-13&rmin=7.3&sort=listened&rel=88-94&review=12'));
  assert.deepEqual(whole, emptyFilters());
  assert.equal(whole.all, false);
  assert.equal(filterSearch(whole).toString(), '');
  // One month is from and to at once.
  assert.equal(filterSearch(readFilters(new URLSearchParams('to=2026-11'))).toString(), 'from=2026-11');
});

test('review filters: reviews only until you ask for every rated album; unrated ones never list', async () => {
  const { applyFilters, emptyFilters } = await load();
  const titles = f => names(applyFilters(ALBUMS, { ...emptyFilters(), ...f }));
  assert.deepEqual(titles({}), ['Trans-Europe Express', 'loveless', 'Computer World']);
  assert.deepEqual(titles({ all: true }), ['Trans-Europe Express', 'Heaven or Las Vegas', 'loveless', 'Computer World']);
});

test('review filters: a month keeps the review filter, and lists albums logged then', async () => {
  const { applyFilters, emptyFilters, listensIn } = await load();
  const nov = { ...emptyFilters(), from: '2026-11', to: '2026-11' };
  // Trans-Europe Express was logged in November and reviewed in December.
  assert.deepEqual(names(applyFilters(ALBUMS, nov)), ['Trans-Europe Express', 'loveless']);
  assert.deepEqual(listensIn(TEE, nov), ['2026-11-05']);
  const dec = { ...nov, from: '2026-12', to: '2026-12' };
  assert.deepEqual(names(applyFilters(ALBUMS, dec)), ['Trans-Europe Express', 'loveless']);
  assert.deepEqual(names(applyFilters(ALBUMS, { ...dec, all: true })), ['Trans-Europe Express', 'Heaven or Las Vegas', 'loveless']);
  // Quebec was logged in November with no rating: counted, never listed.
  assert.equal(names(applyFilters(ALBUMS, { ...nov, all: true })).includes('Quebec'), false);
  assert.equal(names(applyFilters(ALBUMS, nov, 'review')).includes('Quebec'), true);
});

test('review filters: each filter, and skip for "if I changed this one" counts', async () => {
  const { applyFilters, emptyFilters } = await load();
  const titles = f => names(applyFilters(ALBUMS, { ...emptyFilters(), all: true, ...f }));
  // By current rating: loveless is an 8 now, though its review gave it 10.
  assert.deepEqual(titles({ rmin: 8, rmax: 8 }), ['loveless', 'Computer World']);
  assert.deepEqual(titles({ rmin: 10 }), []);
  assert.deepEqual(titles({ artists: ['Kraftwerk'] }), ['Trans-Europe Express', 'Computer World']);
  assert.deepEqual(titles({ rel: [1988, 1994] }), ['Heaven or Las Vegas', 'loveless']);
  assert.deepEqual(titles({ title: 'trans europe' }), ['Trans-Europe Express']);
  assert.deepEqual(titles({ q: 'HEADPHONES' }), ['Trans-Europe Express']);

  const f = { ...emptyFilters(), artists: ['Kraftwerk'], from: '2026-12', to: '2026-12' };
  assert.equal(applyFilters(ALBUMS, f).length, 1);
  assert.equal(applyFilters(ALBUMS, f, 'artist').length, 2);
  assert.equal(applyFilters(ALBUMS, f, 'date').length, 2);
  assert.equal(applyFilters(ALBUMS, f, ['artist', 'date', 'review']).length, 5);
});

test('review filters: months, ratings, release years and artists, counted', async () => {
  const { monthCounts, ratingCounts, yearCounts, releaseSpan, artistOptions } = await load();
  // Every dated entry, repeats and unrated ones included; undated ones aren't listens.
  const months = monthCounts(ALBUMS);
  assert.deepEqual(months.map(r => r.year), [2026]);
  assert.equal(months[0].counts[10], 3);
  assert.equal(months[0].counts[11], 3);
  assert.deepEqual(monthCounts([]), []);
  // A year with nothing logged still gets a row, so the calendar has no gaps.
  assert.deepEqual(monthCounts([TEE, album('x', 'y', 2000, log('2023-01-01'))]).map(r => r.year), [2026, 2025, 2024, 2023]);

  const counts = ratingCounts(ALBUMS);
  assert.equal(counts[15], 2); // 8
  assert.equal(counts[19], 0); // 10

  assert.deepEqual(releaseSpan(ALBUMS), [1977, 2003]);
  const years = yearCounts(ALBUMS, 1977, 2003);
  assert.equal(years.length, 27);
  assert.equal(years[1990 - 1977], 1);

  const options = artistOptions(ALBUMS, [TEE, HEAVEN]);
  assert.deepEqual(options.slice(0, 2).map(o => [o.text, o.count]), [['Cocteau Twins', 1], ['Kraftwerk', 1]]);
  assert.equal(options.find(o => o.text === 'Ween').count, 0);
});

test('review filters: in numbers, listens count every dated entry', async () => {
  const { numbers, emptyFilters } = await load();
  assert.deepEqual(numbers(ALBUMS, emptyFilters()), {
    listens: 6, albums: 4, reviews: 3, highest: { albumId: LOVELESS.albumId, title: 'loveless', rating: 10 },
  });
  const nov = numbers(ALBUMS, { ...emptyFilters(), from: '2026-11', to: '2026-11' });
  assert.deepEqual([nov.listens, nov.albums, nov.reviews], [3, 3, 2]);
  assert.deepEqual(numbers([], emptyFilters()), { listens: 0, albums: 0, reviews: 0, highest: null });
});

test('review sorts: each column both ways, missing values last, ties newest first', async () => {
  const { sortAlbums, reverseReviewSort, reviewSortName } = await load();
  const rated = ALBUMS.filter(a => a.latest);
  const titles = sort => names(sortAlbums(rated, sort));
  // By the day of the review (loveless: November 1), or the day it was written.
  assert.deepEqual(titles('reviewed'), ['Trans-Europe Express', 'Heaven or Las Vegas', 'loveless', 'Computer World']);
  assert.deepEqual(titles('-reviewed'), titles('reviewed').reverse());
  assert.deepEqual(titles('title'), ['Computer World', 'Heaven or Las Vegas', 'loveless', 'Trans-Europe Express']);
  assert.deepEqual(titles('rating'), ['loveless', 'Heaven or Las Vegas', 'Computer World', 'Trans-Europe Express']);
  assert.equal(titles('released')[0], 'loveless');
  assert.equal(titles('artist')[0], 'Heaven or Las Vegas');
  const noYear = album('No year', 'z', null, log('2026-12-30', 5));
  assert.equal(names(sortAlbums([noYear, ...rated], 'released')).at(-1), 'No year');
  assert.equal(names(sortAlbums([noYear, ...rated], '-released')).at(-1), 'No year');
  assert.equal(reverseReviewSort('rating'), '-rating');
  assert.equal(reviewSortName('-reviewed'), 'Oldest first');
});

test('review preview: a note starts near what you searched for when it is further in', async () => {
  const { notePreview } = await load();
  const note = `${'Slow start and a long wait. '.repeat(6)}The Björk-like strings arrive.`;
  assert.equal(notePreview(note, ''), note);
  assert.equal(notePreview(note, 'slow'), note);
  assert.equal(notePreview(note, 'nowhere'), note);
  const shown = notePreview(note, 'bjork like');
  assert.match(shown, /^…\S/);
  assert.ok(shown.indexOf('Björk') < 60 && shown.indexOf('Björk') > 0, shown);
  // Wherever the cut falls, the words before the match show, whole.
  for (let pad = 0; pad < 12; pad += 1) {
    const text = `${'word '.repeat(30)}${'x'.repeat(pad)} then the marimba arrives`;
    const start = notePreview(text, 'marimba');
    assert.match(start, /^…(word|x+|then) .*the marimba/, start);
  }
  assert.ok(notePreview('y'.repeat(9000) + 'marimba', 'marimba').length < 80);
  assert.equal(notePreview(null, 'x'), '');
});
