// Browse all: search, filters, grouping and sorting over the whole
// Collection, all in the browser. State lives in the URL query string.
// The rules themselves (facets, sorts, shelves) live in shared/shelf-rules.mjs,
// shared with the server; this file adds search, labels, URL state, counts
// and groups.
import Fuse from 'fuse.js'
import { countryName, sourceLabel } from '../shelf'
import {
  FACETS, FACET_KEYS, SORTS, ratingBand, decadeOf, lastListenedTime, artistSortKey,
  matchesFacets, matchesFilters, filtersOf, comparatorFor, shelfById, isSort, energyOf, feelOf, sortName, sortsDown, reverseSort,
} from '../../../shared/shelf-rules.mjs'

export {
  FACETS, SORTS, ratingBand, decadeOf, lastListenedTime, artistSortKey, matchesFilters, filtersOf, comparatorFor,
  sortName, sortsDown, reverseSort, energyOf, feelOf,
}

// The filter rail, top to bottom. The rest sit under "More filters": few
// albums are rated or queued, and nearly all share one source.
const byKey = new Map(FACETS.map(f => [f.key, f]))
export const RAIL_FACETS = ['tag', 'energy', 'feel', 'style', 'decade', 'label', 'artist', 'country'].map(key => byKey.get(key))
export const MORE_FACETS = FACETS.filter(f => !RAIL_FACETS.includes(f))

const FIXED_LABELS = {
  queued: 'Queued', 'not-queued': 'Not queued', rated: 'Rated', unrated: 'Not rated',
  reviewed: 'Reviewed', 'not-reviewed': 'Not reviewed',
  calm: 'Calm', steady: 'Steady', loud: 'Loud', unscored: 'No mood score', dark: 'Dark', mixed: 'Mixed', bright: 'Bright',
}

export const GROUPS = [
  ['none', 'None'], ['style', 'Style'], ['decade', 'Decade'], ['country', 'Country'], ['artist', 'Artist A–Z'],
]

// tagNames: Map of tag id (as text) to name, for key 'tag'.
export function facetLabel(key, value, tagNames = null) {
  if (key === 'tag') return tagNames?.get(value) ?? 'Deleted tag'
  if (key === 'country') return countryName(value) || value
  if (key === 'style') return value[0].toUpperCase() + value.slice(1)
  if (key === 'source') return sourceLabel(value)
  if (key === 'rating') return value === '10' ? '10' : `${value}–${value}.5`
  if (['energy', 'feel', 'queue', 'rated', 'reviewed'].includes(key)) return FIXED_LABELS[value] ?? value
  return value
}

// A card's one meta line, unless its shelf has its own ("Last played Mar 2024"): year · main style.
export function defaultMeta(album) {
  return [album.year, album.styles[0] && facetLabel('style', album.styles[0])].filter(Boolean).join(' · ')
}

// When you last listened, short enough for a list column: "Dec 20" this
// year, "Mar 2024" before that, null if never.
export function listenedText(album, now = new Date()) {
  const time = lastListenedTime(album)
  if (!time) return null
  const date = new Date(time)
  return date.toLocaleDateString(undefined, date.getFullYear() === now.getFullYear()
    ? { month: 'short', day: 'numeric' } : { month: 'short', year: 'numeric' })
}

export function artistLetter(artist) {
  const first = artistSortKey(artist).normalize('NFD').replace(/[̀-ͯ]/g, '')[0] || '#'
  return /[a-z]/.test(first) ? first.toUpperCase() : '#'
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
    sort: isSort(params.get('sort')) ? params.get('sort') : d.sort,
    // A shelf's "See all" keeps the shelf's own order until you pick a sort.
    sortChosen: params.has('sort'),
    layout: pick('layout', [['grid'], ['list']], d.layout),
  }
}

// Query string for Browse all with these settings (defaults left out), or
// for the mood map, which reads the same filters.
export function browseSearch(state = {}, view = 'browse') {
  const params = new URLSearchParams({ view })
  if (state.q) params.set('q', state.q)
  for (const key of FACET_KEYS) for (const v of state[key] || []) params.append(key, v)
  if (state.shelf) params.set('shelf', state.shelf)
  if (state.saved) params.set('saved', String(state.saved))
  const d = defaults()
  if (state.group && state.group !== 'none') params.set('group', state.group)
  // The usual sort is left out, except where picking it means something: a
  // shelf has its own order, and a search lists its best matches first.
  if (state.sort && (state.sort !== d.sort || ((state.shelf || state.saved || state.q) && state.sortChosen))) params.set('sort', state.sort)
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

// The order the results are in: 'best' (a search's best matches first, until
// you pick a sort), 'shelf' (a built-in shelf's own order, likewise), or a sort.
export function orderOf(state, shelf = null) {
  if (state.sortChosen) return state.sort
  if (state.q) return 'best'
  return shelf ? 'shelf' : state.sort
}

// Filtered albums in that order.
export function inOrder(albums, order, state, shelf = null) {
  if (order === 'best') return albums // baseResults already has the best match first
  return order === 'shelf' ? [...albums].sort(shelf.sort) : sortAlbums(albums, order, { tagIds: state.tag })
}

// Albums after search and the shelf filter (before facets), a search's best
// matches first.
export function baseResults(albums, index, state, now = new Date()) {
  let list = state.q ? index.search(state.q).map(r => r.item.album) : albums
  if (state.shelf) {
    const shelf = shelfById(albums, state.shelf)
    if (shelf) list = list.filter(a => shelf.filter(a, now))
  }
  return list
}

// ---- Saved shelves (R6e) ----------------------------------------------

export const filtersKey = state => JSON.stringify(filtersOf(state))

// "car · 1970s · Rated": a shelf's rules in words (its suggested name).
export function describeFilters(filters, tagNames) {
  const parts = []
  for (const f of FACETS) for (const v of filters[f.key] || []) parts.push(facetLabel(f.key, v, tagNames))
  return parts.join(' · ')
}

// Every filter cleared.
export const NO_FILTERS = Object.fromEntries(FACET_KEYS.map(key => [key, []]))

// What "Clear all" takes off: the filters and a built-in shelf. The search
// box and a saved shelf you came from stay.
export const CLEAR_ALL = { shelf: null, ...NO_FILTERS }

// How many filters are on, a built-in shelf counting as one.
export const activeFilterCount = state => (state.shelf ? 1 : 0) + FACET_KEYS.reduce((n, key) => n + state[key].length, 0)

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

// Other names people type for a country. Its code is matched too.
const COUNTRY_ALSO = { GB: ['UK', 'Britain', 'England'], US: ['USA', 'America'], KR: ['South Korea'] }

// One filter's values as options for "Find a filter": every value in the
// Collection (all: facetCounts with no filters on), each with how many albums
// picking it would show now (0 when your other filters rule it out).
export function filterOptions(facet, all, now, tagNames) {
  const counts = new Map(now[facet.key])
  return all[facet.key].map(([value]) => ({
    value,
    text: facetLabel(facet.key, value, tagNames),
    count: counts.get(value) ?? 0,
    ...(facet.key === 'country' ? { also: [value, ...(COUNTRY_ALSO[value] ?? [])] } : {}),
  }))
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
