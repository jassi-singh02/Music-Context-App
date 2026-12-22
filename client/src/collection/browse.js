// Browse all: search, filters, grouping and sorting over the whole
// Collection, all in the browser. State lives in the URL query string.
import Fuse from 'fuse.js'
import { countryName, sourceLabel } from '../shelf'
import { shelfById } from './shelves'

// Rating bands: 9 means 9–9.5; 10 is its own.
export const ratingBand = rating => (rating === null || rating === undefined ? null : String(Math.floor(rating)))

// Filters. The first six are yours (tags, queue, ratings, reviews, source),
// the rest describe the music. order: 'fixed' keeps `options` order, 'desc'
// sorts values high to low, otherwise most albums first. Picking several
// values matches any of them, except matchAll (tags: "car" and "sadder").
export const FACETS = [
  { key: 'tag', label: 'Tags', matchAll: true, values: a => a.tags.map(t => String(t.id)) },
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
const FACET_KEYS = FACETS.map(f => f.key)

const FIXED_LABELS = {
  queued: 'Queued', 'not-queued': 'Not queued', rated: 'Rated', unrated: 'Not rated',
  reviewed: 'Reviewed', 'not-reviewed': 'Not reviewed',
}

export const GROUPS = [
  ['none', 'None'], ['style', 'Style'], ['decade', 'Decade'], ['country', 'Country'], ['artist', 'Artist A–Z'],
]

export const SORTS = [
  ['plays', 'Most played'], ['added', 'Recently added'], ['year', 'Year'], ['artist', 'Artist A–Z'],
  ['rating', 'Your rating'], ['logged', 'Times logged'], ['lastListened', 'Last listened'],
  ['tagged', 'Recently tagged'],
]

// The later of the newest dated log entry and the last scrobble, as a time
// (0 when neither exists).
export function lastListenedTime(album) {
  const logged = album.lastLoggedOn ? new Date(`${album.lastLoggedOn}T12:00:00`).getTime() : 0
  const played = album.lastPlayedAt ? new Date(album.lastPlayedAt).getTime() : 0
  return Math.max(logged, played)
}

export function decadeOf(year) {
  return Number.isInteger(year) && year > 1000 ? `${Math.floor(year / 10) * 10}s` : null
}

// tagNames: Map of tag id (as text) to name, for key 'tag'.
export function facetLabel(key, value, tagNames = null) {
  if (key === 'tag') return tagNames?.get(value) ?? 'Deleted tag'
  if (key === 'country') return countryName(value) || value
  if (key === 'style') return value[0].toUpperCase() + value.slice(1)
  if (key === 'source') return sourceLabel(value)
  if (key === 'rating') return value === '10' ? '10' : `${value}–${value}.5`
  if (key === 'queue' || key === 'rated' || key === 'reviewed') return FIXED_LABELS[value] ?? value
  return value
}

// A card's one meta line, unless its shelf has its own ("Last played Mar 2024"): year · main style.
export function defaultMeta(album) {
  return [album.year, album.styles[0] && facetLabel('style', album.styles[0])].filter(Boolean).join(' · ')
}

// "The Beatles" sorts under B.
export function artistSortKey(artist) {
  return String(artist || '').replace(/^the\s+/i, '').toLocaleLowerCase()
}

export function artistLetter(artist) {
  const first = artistSortKey(artist).normalize('NFD').replace(/[̀-ͯ]/g, '')[0] || '#'
  return /[a-z]/.test(first) ? first.toUpperCase() : '#'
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

const byArtist = (a, b) => artistSortKey(a.artist).localeCompare(artistSortKey(b.artist)) || a.title.localeCompare(b.title)
const SORTERS = {
  plays: (a, b) => (b.plays ?? -1) - (a.plays ?? -1) || byArtist(a, b),
  added: (a, b) => new Date(b.addedAt) - new Date(a.addedAt),
  year: (a, b) => (b.year ?? -Infinity) - (a.year ?? -Infinity) || byArtist(a, b),
  artist: byArtist,
  rating: (a, b) => (b.rating ?? -1) - (a.rating ?? -1) || byArtist(a, b),
  logged: (a, b) => b.logCount - a.logCount || byArtist(a, b),
  lastListened: (a, b) => lastListenedTime(b) - lastListenedTime(a) || byArtist(a, b),
}

// ---- URL state ----------------------------------------------------------

const isPhone = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 600px)').matches

// Defaults differ on a phone: a list sorted A–Z, with the jump strip.
export function defaults() {
  return isPhone() ? { sort: 'artist', layout: 'list' } : { sort: 'plays', layout: 'grid' }
}

export function readState(params) {
  const d = defaults()
  const pick = (name, options, fallback) => {
    const v = params.get(name)
    return options.some(([key]) => key === v) ? v : fallback
  }
  return {
    q: (params.get('q') || '').slice(0, 100),
    ...Object.fromEntries(FACET_KEYS.map(key => [key, params.getAll(key).slice(0, 50)])),
    shelf: params.get('shelf') || null,
    // The saved shelf being looked at (See all on its row), so changes can update it.
    saved: /^\d{1,12}$/.test(params.get('saved') || '') ? Number(params.get('saved')) : null,
    group: pick('group', GROUPS, 'none'),
    sort: pick('sort', SORTS, d.sort),
    // A shelf's "See all" keeps the shelf's own order until you pick a sort.
    sortChosen: params.has('sort'),
    layout: pick('layout', [['grid'], ['list']], d.layout),
  }
}

// Query string for Browse all with these settings (defaults left out).
export function browseSearch(state = {}) {
  const params = new URLSearchParams({ view: 'browse' })
  if (state.q) params.set('q', state.q)
  for (const key of FACET_KEYS) for (const v of state[key] || []) params.append(key, v)
  if (state.shelf) params.set('shelf', state.shelf)
  if (state.saved) params.set('saved', String(state.saved))
  const d = defaults()
  if (state.group && state.group !== 'none') params.set('group', state.group)
  if (state.sort && (state.sort !== d.sort || ((state.shelf || state.saved) && state.sortChosen))) params.set('sort', state.sort)
  if (state.layout && state.layout !== d.layout) params.set('layout', state.layout)
  return `?${params}`
}

// ---- Search, filter, count ---------------------------------------------

export function searchIndex(albums) {
  const docs = albums.map(a => ({
    album: a,
    title: a.title,
    artist: a.artist,
    label: a.label || '',
    year: a.year ? String(a.year) : '',
    country: [countryName(a.country), a.country].filter(Boolean).join(' '),
    styles: a.styles,
    tags: a.tags.map(t => t.name),
  }))
  return new Fuse(docs, {
    keys: [{ name: 'title', weight: 2 }, { name: 'artist', weight: 2 }, 'label', 'year', 'country', 'styles', 'tags'],
    threshold: 0.33,
    ignoreLocation: true,
  })
}

function matchesFacets(album, state, skip = null) {
  return FACETS.every(f => {
    if (f.key === skip) return true
    const wanted = state[f.key] || []
    if (!wanted.length) return true
    const values = f.values(album)
    return f.matchAll ? wanted.every(w => values.includes(w)) : wanted.some(w => values.includes(w))
  })
}

// Albums after search and the shelf filter (before facets): search keeps
// Fuse's best-first order only when there's no explicit sort to apply.
export function baseResults(albums, index, state, now = new Date()) {
  let list = state.q ? index.search(state.q).map(r => r.item.album) : albums
  if (state.shelf) {
    const shelf = shelfById(albums, state.shelf)
    if (shelf) list = list.filter(a => shelf.filter(a, now))
  }
  return list
}

// ---- Saved shelves (R6e) ----------------------------------------------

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

export const filtersKey = state => JSON.stringify(filtersOf(state))

export function matchesFilters(album, filters) {
  return matchesFacets(album, filters)
}

// "car · 1970s · Rated": a shelf's rules in words (its suggested name).
export function describeFilters(filters, tagNames) {
  const parts = []
  for (const f of FACETS) for (const v of filters[f.key] || []) parts.push(facetLabel(f.key, v, tagNames))
  return parts.join(' · ')
}

// Every filter cleared (for "Clear all").
export const NO_FILTERS = Object.fromEntries(FACET_KEYS.map(key => [key, []]))

export function applyFacets(list, state) {
  return list.filter(a => matchesFacets(a, state))
}

// Every tag in the Collection as [id, name], most used first, then A–Z.
export function tagList(albums) {
  const byId = new Map()
  for (const a of albums) {
    for (const t of a.tags) {
      const entry = byId.get(t.id) || { id: String(t.id), name: t.name, n: 0 }
      entry.n += 1
      byId.set(t.id, entry)
    }
  }
  return [...byId.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).map(t => [t.id, t.name])
}

// Counts per facet value among albums passing every other filter, so a
// count always says how many you'd see by ticking it. Tags match all, so
// their counts also respect the tags already picked, and every tag is listed
// (0 included) in a fixed order: most used across the Collection first.
export function facetCounts(list, state, allTags = []) {
  const out = {}
  for (const f of FACETS) {
    const counts = new Map()
    for (const album of list) {
      if (!matchesFacets(album, state, f.matchAll ? null : f.key)) continue
      for (const v of f.values(album)) counts.set(v, (counts.get(v) || 0) + 1)
    }
    if (f.matchAll) {
      out[f.key] = allTags.map(([id]) => [id, counts.get(id) || 0])
      continue
    }
    const sorted = [...counts.entries()]
    if (f.order === 'fixed') sorted.sort((a, b) => f.options.indexOf(a[0]) - f.options.indexOf(b[0]))
    else if (f.order === 'desc') sorted.sort((a, b) => b[0].localeCompare(a[0], undefined, { numeric: true }))
    else sorted.sort((a, b) => b[1] - a[1] || facetLabel(f.key, a[0]).localeCompare(facetLabel(f.key, b[0])))
    out[f.key] = sorted
  }
  return out
}

// "Recently tagged" goes by the tags being filtered on (tagIds), if any.
export function comparatorFor(sort, { tagIds = [] } = {}) {
  if (sort === 'tagged') return (a, b) => lastTaggedTime(b, tagIds) - lastTaggedTime(a, tagIds) || byArtist(a, b)
  return SORTERS[sort] || SORTERS.plays
}

export function sortAlbums(list, sort, options) {
  return [...list].sort(comparatorFor(sort, options))
}

// [{ key, label, items }] in display order. Style groups by an album's first
// (main) style, so each album appears once.
export function groupAlbums(list, group) {
  if (group === 'none') return [{ key: 'all', label: null, items: list }]
  const keyOf = {
    style: a => a.styles[0] ?? null,
    decade: a => decadeOf(a.year),
    country: a => a.country ?? null,
    artist: a => artistLetter(a.artist),
  }[group]
  const groups = new Map()
  for (const album of list) {
    const key = keyOf(album) ?? '~none'
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(album)
  }
  const none = { style: 'No style yet', decade: 'Year unknown', country: 'Country unknown', artist: '#' }[group]
  const labelOf = key => (key === '~none' ? none : group === 'artist' ? key : facetLabel(group, key))
  const entries = [...groups.entries()].map(([key, items]) => ({ key, label: labelOf(key), items }))
  entries.sort((a, b) => {
    if (a.key === '~none') return 1
    if (b.key === '~none') return -1
    if (group === 'decade') return b.key.localeCompare(a.key)
    if (group === 'artist') return a.key === '#' ? 1 : b.key === '#' ? -1 : a.key.localeCompare(b.key)
    return b.items.length - a.items.length || a.label.localeCompare(b.label)
  })
  return entries
}
