// Browse all: search, filters, grouping and sorting over the whole
// Collection, all in the browser. State lives in the URL query string.
import Fuse from 'fuse.js'
import { countryName } from '../shelf'
import { shelfById } from './shelves'

export const FACETS = [
  { key: 'style', label: 'Style', values: a => a.styles },
  { key: 'decade', label: 'Decade', values: a => (decadeOf(a.year) ? [decadeOf(a.year)] : []) },
  { key: 'country', label: 'Country', values: a => (a.country ? [a.country] : []) },
]

export const GROUPS = [
  ['none', 'None'], ['style', 'Style'], ['decade', 'Decade'], ['country', 'Country'], ['artist', 'Artist A–Z'],
]

export const SORTS = [
  ['plays', 'Most played'], ['added', 'Recently added'], ['year', 'Year'], ['artist', 'Artist A–Z'],
  ['rating', 'Your rating'], ['logged', 'Times logged'],
]

export function decadeOf(year) {
  return Number.isInteger(year) && year > 1000 ? `${Math.floor(year / 10) * 10}s` : null
}

export function facetLabel(key, value) {
  if (key === 'country') return countryName(value) || value
  if (key === 'style') return value[0].toUpperCase() + value.slice(1)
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

const byArtist = (a, b) => artistSortKey(a.artist).localeCompare(artistSortKey(b.artist)) || a.title.localeCompare(b.title)
const SORTERS = {
  plays: (a, b) => (b.plays ?? -1) - (a.plays ?? -1) || byArtist(a, b),
  added: (a, b) => new Date(b.addedAt) - new Date(a.addedAt),
  year: (a, b) => (b.year ?? -Infinity) - (a.year ?? -Infinity) || byArtist(a, b),
  artist: byArtist,
  rating: (a, b) => (b.rating ?? -1) - (a.rating ?? -1) || byArtist(a, b),
  logged: (a, b) => b.logCount - a.logCount || byArtist(a, b),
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
    style: params.getAll('style'),
    decade: params.getAll('decade'),
    country: params.getAll('country'),
    shelf: params.get('shelf') || null,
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
  for (const key of ['style', 'decade', 'country']) for (const v of state[key] || []) params.append(key, v)
  if (state.shelf) params.set('shelf', state.shelf)
  const d = defaults()
  if (state.group && state.group !== 'none') params.set('group', state.group)
  if (state.sort && (state.sort !== d.sort || (state.shelf && state.sortChosen))) params.set('sort', state.sort)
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
  }))
  return new Fuse(docs, {
    keys: [{ name: 'title', weight: 2 }, { name: 'artist', weight: 2 }, 'label', 'year', 'country', 'styles'],
    threshold: 0.33,
    ignoreLocation: true,
  })
}

function matchesFacets(album, state, skip = null) {
  return FACETS.every(f => {
    if (f.key === skip) return true
    const wanted = state[f.key]
    if (!wanted.length) return true
    const values = f.values(album)
    return wanted.some(w => values.includes(w))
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

export function applyFacets(list, state) {
  return list.filter(a => matchesFacets(a, state))
}

// Counts per facet value among albums passing every other filter, so a
// count always says how many you'd see by ticking it.
export function facetCounts(list, state) {
  const out = {}
  for (const f of FACETS) {
    const counts = new Map()
    for (const album of list) {
      if (!matchesFacets(album, state, f.key)) continue
      for (const v of f.values(album)) counts.set(v, (counts.get(v) || 0) + 1)
    }
    const sorted = [...counts.entries()]
    if (f.key === 'decade') sorted.sort((a, b) => b[0].localeCompare(a[0]))
    else sorted.sort((a, b) => b[1] - a[1] || facetLabel(f.key, a[0]).localeCompare(facetLabel(f.key, b[0])))
    out[f.key] = sorted
  }
  return out
}

export function sortAlbums(list, sort) {
  return [...list].sort(SORTERS[sort] || SORTERS.plays)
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
