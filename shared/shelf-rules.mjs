// The Collection's shelf rules, shared by the browser and the server (S2):
// which albums are on a shelf and in what order. Plain functions over the
// albums GET /api/collection returns (server/lib/collection.js builds them),
// so the Collection page and a Spotify playlist always agree.
//
// No React, no Fuse, no labels that need the browser: search, URL state,
// facet counts and display text stay in client/src/collection/browse.js.
// The server loads this file with import() from CommonJS.
//
// Each shelf: { id, title, subtitle, filter(album, now), sort(a, b),
// browseQuery, meta?(album), style?, needsScrobbles? }. meta is the card's
// one line when the shelf has its own; style 'spines' files it spine-out
// (default: ledge).

export const TOP_SHELF_MAX = 20
export const LEDGE_MAX = 8 // covers on a face-out ledge
export const SPINES_MAX = 20 // spines on a spine shelf
export const RECENT_DAYS = 30
export const STALE_MIN_PLAYS = 50
export const STALE_MONTHS = 6
export const PARTIAL_MIN_PLAYS = 30
export const PARTIAL_MAX_SHARE = 0.5
export const STYLE_SHELVES = 2

const DAY_MS = 24 * 60 * 60 * 1000

// ---- Filters (Browse all's facets) --------------------------------------

// Rating bands: 9 means 9–9.5; 10 is its own.
export const ratingBand = rating => (rating === null || rating === undefined ? null : String(Math.floor(rating)))

export function decadeOf(year) {
  return Number.isInteger(year) && year > 1000 ? `${Math.floor(year / 10) * 10}s` : null
}

// How an album feels, in words, from its mood scores (0–100, slice M1):
// Calm under 40, Loud from 65; Dark under 40, Bright over 55. Each band runs
// from its first score up to the next band's. The mood map draws its lines here.
export const ENERGY_BANDS = [['calm', 0, 40], ['steady', 40, 65], ['loud', 65, 100]]
export const FEEL_BANDS = [['dark', 0, 40], ['mixed', 40, 56], ['bright', 56, 100]]

// The word for a score; null without one.
const wordFor = (bands, score) => (score === undefined || score === null ? null
  : (bands.find(([, , to]) => score < to) ?? bands.at(-1))[0])
export const energyOf = album => wordFor(ENERGY_BANDS, album.mood?.energy)
export const feelOf = album => wordFor(FEEL_BANDS, album.mood?.valence)

// Filters. Tags, queue, ratings, reviews and source are yours,
// the rest describe the music. order: 'fixed' keeps `options` order, 'desc'
// sorts values high to low, otherwise most albums first. Picking several
// values matches any of them, except matchAll (tags: "car" and "sadder").
export const FACETS = [
  { key: 'tag', label: 'Tags', matchAll: true, values: a => a.tags.map(t => String(t.id)) },
  // 'unscored' sits under Energy only: an album has both scores or neither.
  { key: 'energy', label: 'Energy', order: 'fixed', options: ['calm', 'steady', 'loud', 'unscored'],
    values: a => [energyOf(a) ?? 'unscored'] },
  { key: 'feel', label: 'Feel', order: 'fixed', options: ['dark', 'mixed', 'bright'],
    values: a => (feelOf(a) ? [feelOf(a)] : []) },
  { key: 'queue', label: 'Queue', order: 'fixed', options: ['queued', 'not-queued'],
    values: a => [a.queuedAt ? 'queued' : 'not-queued'] },
  { key: 'rated', label: 'Rated', order: 'fixed', options: ['rated', 'unrated'],
    values: a => [a.rating !== null ? 'rated' : 'unrated'] },
  { key: 'rating', label: 'Rating', order: 'desc', values: a => (a.rating !== null ? [ratingBand(a.rating)] : []) },
  { key: 'reviewed', label: 'Reviewed', order: 'fixed', options: ['reviewed', 'not-reviewed'],
    values: a => [a.reviewed ? 'reviewed' : 'not-reviewed'] },
  { key: 'source', label: 'Source', values: a => (a.sourceType ? [a.sourceType] : []) },
  { key: 'style', label: 'Style', values: a => a.styles },
  { key: 'decade', label: 'Decade', order: 'desc', values: a => (decadeOf(a.year) ? [decadeOf(a.year)] : []) },
  { key: 'country', label: 'Country', values: a => (a.country ? [a.country] : []) },
  { key: 'artist', label: 'Artist', values: a => (a.artist ? [a.artist] : []) },
  { key: 'label', label: 'Label', values: a => (a.label ? [a.label] : []) },
]
export const FACET_KEYS = FACETS.map(f => f.key)

// skip: one facet to leave out (facet counts ask "what if I ticked this?").
export function matchesFacets(album, state, skip = null) {
  return FACETS.every(f => {
    if (f.key === skip) return true
    const wanted = state[f.key] || []
    if (!wanted.length) return true
    const values = f.values(album)
    return f.matchAll ? wanted.every(w => values.includes(w)) : wanted.some(w => values.includes(w))
  })
}

export function matchesFilters(album, filters) {
  return matchesFacets(album, filters)
}

// The filters in a state (or a saved shelf's rules), non-empty lists only, in
// a fixed order with sorted values: equal strings mean equal rules.
export function filtersOf(state) {
  const out = {}
  for (const key of FACET_KEYS) {
    const values = [...new Set(state[key] || [])].sort()
    if (values.length) out[key] = values
  }
  return out
}

// ---- Sorts --------------------------------------------------------------

// Each sort: [key, name, name when reversed]. A sort reversed is written with
// a minus: "-year" is the oldest first (the URL, saved shelves).
export const SORTS = [
  ['plays', 'Most played', 'Least played'],
  ['added', 'Recently added', 'Added longest ago'],
  ['year', 'Year, newest first', 'Year, oldest first'],
  ['artist', 'Artist A–Z', 'Artist Z–A'],
  ['rating', 'Your rating', 'Your rating, lowest first'],
  ['logged', 'Times logged', 'Times logged, fewest first'],
  ['lastListened', 'Last listened', 'Longest since listened'],
  ['tagged', 'Recently tagged', 'Tagged longest ago'],
  ['title', 'Title A–Z', 'Title Z–A'],
  ['style', 'Style A–Z', 'Style Z–A'],
  ['label', 'Label A–Z', 'Label Z–A'],
  ['country', 'Country A–Z', 'Country Z–A'],
  ['energy', 'Energy, loudest first', 'Energy, calmest first'],
  ['feel', 'Feel, brightest first', 'Feel, darkest first'],
]

const sortKey = sort => String(sort).replace(/^-/, '')
export const isReversed = sort => String(sort).startsWith('-')
export const reverseSort = sort => (isReversed(sort) ? sortKey(sort) : `-${sort}`)
export const isSort = sort => typeof sort === 'string' && SORTS.some(([key]) => key === sortKey(sort))

export function sortName(sort) {
  const [, name, reversed] = SORTS.find(([key]) => key === sortKey(sort)) ?? SORTS[0]
  return isReversed(sort) ? reversed : name
}

// The later of the newest dated log entry and the last scrobble, as a time
// (0 when neither exists).
export function lastListenedTime(album) {
  const logged = album.lastLoggedOn ? new Date(`${album.lastLoggedOn}T12:00:00`).getTime() : 0
  const played = album.lastPlayedAt ? new Date(album.lastPlayedAt).getTime() : 0
  return Math.max(logged, played)
}

// "The Beatles" sorts under B.
export function artistSortKey(artist) {
  return String(artist || '').replace(/^the\s+/i, '').toLocaleLowerCase()
}

// When the album last got one of these tags (any tag when none are given).
function lastTaggedTime(album, tagIds) {
  let latest = 0
  for (const t of album.tags) {
    if (tagIds.length && !tagIds.includes(String(t.id))) continue
    latest = Math.max(latest, new Date(t.taggedAt).getTime() || 0)
  }
  return latest
}

// Countries sort by name, not code: Germany (DE) under G.
const regionNames = new Intl.DisplayNames(['en'], { type: 'region' })
function countrySortKey(code) {
  if (!code) return null
  try {
    return regionNames.of(code).toLocaleLowerCase()
  } catch {
    return String(code).toLocaleLowerCase()
  }
}

export const byArtist = (a, b) => artistSortKey(a.artist).localeCompare(artistSortKey(b.artist)) || a.title.localeCompare(b.title)

// value: what an album sorts by, null when it has none; down: high to low
// (a sort's usual way round); ties: albums level on it, by artist.
const SORT_RULES = {
  plays: { value: a => a.plays, down: true },
  added: { value: a => new Date(a.addedAt).getTime(), down: true, ties: () => 0 },
  year: { value: a => a.year, down: true },
  artist: { value: a => artistSortKey(a.artist) },
  rating: { value: a => a.rating, down: true },
  logged: { value: a => a.logCount, down: true },
  lastListened: { value: a => lastListenedTime(a) || null, down: true },
  tagged: { value: (a, tagIds) => lastTaggedTime(a, tagIds) || null, down: true },
  title: { value: a => artistSortKey(a.title) },
  style: { value: a => a.styles[0]?.toLocaleLowerCase() ?? null },
  label: { value: a => a.label?.toLocaleLowerCase() ?? null },
  country: { value: a => countrySortKey(a.country) },
  energy: { value: a => a.mood?.energy, down: true },
  feel: { value: a => a.mood?.valence, down: true },
}

// Does this sort run high to low? (Which way a column's arrow points.)
export const sortsDown = sort => Boolean(SORT_RULES[sortKey(sort)]?.down) !== isReversed(sort)

// Albums with nothing to sort by go last, whichever way round it is.
// "Recently tagged" goes by the tags being filtered on (tagIds), if any.
export function comparatorFor(sort, { tagIds = [] } = {}) {
  const known = isSort(sort) ? sort : 'plays'
  const { value, ties = byArtist } = SORT_RULES[sortKey(known)]
  const sign = sortsDown(known) ? -1 : 1
  return (a, b) => {
    const x = value(a, tagIds) ?? null
    const y = value(b, tagIds) ?? null
    if (x === null || y === null) return (x === null) - (y === null) || ties(a, b)
    return sign * (typeof x === 'string' ? x.localeCompare(y) : x - y) || ties(a, b)
  }
}

// ---- Built-in shelves ---------------------------------------------------

const byPlays = (a, b) => (b.plays ?? 0) - (a.plays ?? 0)
const monthYear = iso => new Date(iso).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })

function monthsAgo(now, months) {
  const d = new Date(now)
  d.setMonth(d.getMonth() - months)
  return d
}

export const topShelf = {
  id: 'top',
  title: 'Top shelf',
  subtitle: 'Your favorites, in your order',
  filter: album => album.topShelfPosition !== null,
  sort: (a, b) => a.topShelfPosition - b.topShelfPosition,
  browseQuery: { shelf: 'top' },
  style: 'spines',
}

export const queueShelf = {
  id: 'queue',
  title: 'Queue',
  subtitle: 'To listen to, newest first',
  filter: album => album.queuedAt !== null,
  sort: (a, b) => new Date(b.queuedAt) - new Date(a.queuedAt),
  browseQuery: { shelf: 'queue' },
}

// "9.5", "8" (whole numbers without ".0").
const ratingText = r => Number(r).toFixed(1).replace(/\.0$/, '')
const dayMonthYear = iso => monthYear(`${iso}T12:00:00`)

export const rated = {
  id: 'rated',
  title: 'Rated',
  subtitle: 'Your ratings, highest first',
  filter: album => album.rating !== null,
  sort: (a, b) => b.rating - a.rating || (b.plays ?? 0) - (a.plays ?? 0),
  browseQuery: { shelf: 'rated' },
  meta: album => `Rated ${ratingText(album.rating)}`,
}

export const reviewed = {
  id: 'reviewed',
  title: 'Reviewed',
  subtitle: 'Albums you rated and wrote about, newest first',
  filter: album => album.reviewed,
  sort: (a, b) => String(b.lastReviewedOn ?? '').localeCompare(String(a.lastReviewedOn ?? '')),
  browseQuery: { shelf: 'reviewed' },
  meta: album => (album.lastReviewedOn ? `Reviewed ${dayMonthYear(album.lastReviewedOn)}` : 'Reviewed'),
}

export const recentlyAdded = {
  id: 'recent',
  title: 'Recently added',
  subtitle: `Added in the last ${RECENT_DAYS} days`,
  filter: (album, now) => now - new Date(album.addedAt) <= RECENT_DAYS * DAY_MS,
  sort: (a, b) => new Date(b.addedAt) - new Date(a.addedAt),
  browseQuery: { shelf: 'recent' },
}

export const notInAWhile = {
  id: 'stale',
  title: 'Haven’t played in a while',
  subtitle: `${STALE_MIN_PLAYS}+ plays, nothing in ${STALE_MONTHS} months`,
  needsScrobbles: true,
  filter: (album, now) => (album.plays ?? 0) >= STALE_MIN_PLAYS
    && album.lastPlayedAt !== null && new Date(album.lastPlayedAt) < monthsAgo(now, STALE_MONTHS),
  sort: byPlays,
  browseQuery: { shelf: 'stale' },
  meta: album => `Last played ${monthYear(album.lastPlayedAt)}`,
}

export const heardPart = {
  id: 'partial',
  title: 'Only heard part of',
  subtitle: `${PARTIAL_MIN_PLAYS}+ plays, under half the tracks`,
  needsScrobbles: true,
  filter: album => (album.plays ?? 0) >= PARTIAL_MIN_PLAYS
    && album.trackCount > 0 && album.distinctTracksPlayed !== null
    && album.distinctTracksPlayed / album.trackCount < PARTIAL_MAX_SHARE,
  sort: byPlays,
  browseQuery: { shelf: 'partial' },
  meta: album => `Heard ${album.distinctTracksPlayed} of ${album.trackCount} tracks`,
}

// The most common styles, most albums first (ties: A–Z).
export function topStyles(albums, limit) {
  const counts = new Map()
  for (const album of albums) for (const style of album.styles) counts.set(style, (counts.get(style) || 0) + 1)
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
}

function styleShelf(style) {
  return {
    id: `style:${style}`,
    title: `${style[0].toUpperCase()}${style.slice(1)}`,
    subtitle: 'One of your most common styles',
    filter: album => album.styles.includes(style),
    sort: byPlays,
    browseQuery: { style: [style] },
  }
}

// ---- Saved shelves (R6e) ------------------------------------------------

// A saved shelf ({ id, name, filters, sort, style }) as a shelf: its rules
// and order. The browser adds its subtitle and See all link (savedShelf in
// client/src/collection/shelves.js).
export function savedShelfRules(saved) {
  return {
    id: `saved:${saved.id}`,
    savedId: saved.id,
    title: saved.name,
    filter: album => matchesFilters(album, saved.filters),
    sort: comparatorFor(saved.sort, { tagIds: saved.filters.tag || [] }),
    style: saved.style ?? 'ledge',
  }
}

// ---- All shelves ----------------------------------------------------------

// Every shelf in page order. saved: saved shelves already built (by
// savedShelfRules or the browser's savedShelf); they come right after Queue.
export function allShelves(albums, saved = []) {
  return [
    topShelf, queueShelf, ...saved, recentlyAdded, rated, reviewed, notInAWhile, heardPart,
    ...topStyles(albums, STYLE_SHELVES).map(([style]) => styleShelf(style)),
  ]
}

export function shelfById(albums, id, saved = []) {
  return allShelves(albums, saved).find(s => s.id === id) ?? null
}

// A shelf's albums, in its order.
export function shelfAlbums(shelf, albums, now = new Date()) {
  return albums.filter(a => shelf.filter(a, now)).sort(shelf.sort)
}

// Shelves with their albums, in order. Empty shelves are left out (the Top
// shelf is kept so it can be filled), and so are the scrobble shelves until
// the history has synced.
export function buildShelves(albums, { scrobblesReady, saved = [], now = new Date() }) {
  return allShelves(albums, saved)
    .filter(shelf => !shelf.needsScrobbles || scrobblesReady)
    .map(shelf => {
      const items = shelfAlbums(shelf, albums, now)
      return { shelf, items, total: items.length }
    })
    .filter(({ shelf, total }) => total > 0 || shelf.id === 'top')
}

// Shelves that can follow you to Spotify (Phase 3), by stable key: the
// built-in shelves except the style shelves (they change with your top
// styles; parked Dec 25), and every saved shelf as `saved:<id>`.
export const SYNCABLE_BUILT_IN = ['queue', 'top', 'recent', 'rated', 'reviewed', 'stale', 'partial']

export function isSyncableKey(key) {
  return SYNCABLE_BUILT_IN.includes(key) || /^saved:\d{1,12}$/.test(String(key))
}
