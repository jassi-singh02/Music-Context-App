// Reviews' filters, sorts and counts (R3). The page loads every dated log
// entry and does all of this in the browser, as Browse all does. Plain
// functions with no React, so the server's tests can cover them.
//
// An entry is { id, listenedOn: 'YYYY-MM-DD', rating: number|null, note,
// createdAt, albumId, album: { artist, title, year, coverUrl } }.
//
// Filters f: { from, to: 'YYYY-MM' or null (when you listened), rmin, rmax:
// halves 0.5–10 (null is the end of the scale), unrated: keep unrated entries
// while the rating range is narrowed, artists: [names], rel: [from, to]
// album release years or null, title: text in the album title, q: text in
// the note, sort }.
import { searchWords } from './filter-search.mjs'

export const RATING_MIN = 0.5
export const RATING_MAX = 10
export const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

// [sort, name, reversed name, newest/highest first?]. Click a column to
// sort by it; again to turn it round (a leading "-").
export const REVIEW_SORTS = [
  ['listened', 'Newest first', 'Oldest first', true],
  ['title', 'Album A–Z', 'Album Z–A', false],
  ['artist', 'Artist A–Z', 'Artist Z–A', false],
  ['released', 'Released, newest first', 'Released, oldest first', true],
  ['rating', 'Highest rated', 'Lowest rated', true],
]
export const DEFAULT_SORT = 'listened'

const sortKey = sort => String(sort).replace(/^-/, '')
const isReversed = sort => String(sort).startsWith('-')
const sortRow = sort => REVIEW_SORTS.find(([key]) => key === sortKey(sort))
export const isReviewSort = sort => typeof sort === 'string' && Boolean(sortRow(sort))
export const reverseReviewSort = sort => (isReversed(sort) ? sortKey(sort) : `-${sort}`)
export const reviewSortName = sort => { const [, name, reversed] = sortRow(sort) ?? REVIEW_SORTS[0]; return isReversed(sort) ? reversed : name }
export const reviewSortsDown = sort => Boolean((sortRow(sort) ?? REVIEW_SORTS[0])[3]) !== isReversed(sort)

// The filter groups, for applyFilters' skip and for chips.
export const FILTER_GROUPS = ['date', 'rating', 'artist', 'released', 'title', 'q']

export function emptyFilters() {
  return { from: null, to: null, rmin: null, rmax: null, unrated: false, artists: [], rel: null, title: '', q: '', sort: DEFAULT_SORT }
}

const half = value => {
  const n = Number(value)
  return Number.isFinite(n) && n >= RATING_MIN && n <= RATING_MAX && Number.isInteger(n * 2) ? n : null
}
const year = value => {
  const n = Number(value)
  return Number.isInteger(n) && n >= 1000 && n <= 9999 ? n : null
}

// From the address. Anything that doesn't parse is left out.
export function readFilters(params) {
  const f = emptyFilters()
  const from = params.get('from')
  const to = params.get('to')
  if (MONTH.test(from ?? '')) f.from = from
  if (MONTH.test(to ?? '')) f.to = to
  if (f.to && !f.from) f.from = f.to
  if (f.from && !f.to) f.to = f.from
  if (f.from > f.to) [f.from, f.to] = [f.to, f.from]
  f.rmin = half(params.get('rmin'))
  f.rmax = half(params.get('rmax'))
  if (f.rmin !== null && f.rmax !== null && f.rmin > f.rmax) [f.rmin, f.rmax] = [f.rmax, f.rmin]
  if (f.rmin === RATING_MIN) f.rmin = null
  if (f.rmax === RATING_MAX) f.rmax = null
  f.unrated = params.get('unrated') === '1' && ratingNarrowed(f)
  f.artists = [...new Set(params.getAll('artist').filter(Boolean))]
  const rel = /^(\d{4})-(\d{4})$/.exec(params.get('rel') ?? '')
  if (rel) {
    const [lo, hi] = [year(rel[1]), year(rel[2])].sort((a, b) => a - b)
    if (lo !== null && hi !== null) f.rel = [lo, hi]
  }
  f.title = (params.get('title') ?? '').trim().slice(0, 100)
  f.q = (params.get('q') ?? '').trim().slice(0, 100)
  const sort = params.get('sort')
  if (isReviewSort(sort)) f.sort = sort
  return f
}

// To the address: only what differs from the defaults.
export function filterSearch(f) {
  const params = new URLSearchParams()
  if (f.from) {
    params.set('from', f.from)
    if (f.to && f.to !== f.from) params.set('to', f.to)
  }
  if (f.rmin !== null && f.rmin !== RATING_MIN) params.set('rmin', String(f.rmin))
  if (f.rmax !== null && f.rmax !== RATING_MAX) params.set('rmax', String(f.rmax))
  if (f.unrated && ratingNarrowed(f)) params.set('unrated', '1')
  for (const a of f.artists) params.append('artist', a)
  if (f.rel) params.set('rel', `${f.rel[0]}-${f.rel[1]}`)
  if (f.title) params.set('title', f.title)
  if (f.q) params.set('q', f.q)
  if (f.sort && f.sort !== DEFAULT_SORT) params.set('sort', f.sort)
  return params
}

export function ratingNarrowed(f) {
  return (f.rmin !== null && f.rmin > RATING_MIN) || (f.rmax !== null && f.rmax < RATING_MAX)
}

// Which filter groups are on.
export function activeGroups(f) {
  return FILTER_GROUPS.filter(g => ({
    date: Boolean(f.from),
    rating: ratingNarrowed(f),
    artist: f.artists.length > 0,
    released: Boolean(f.rel),
    title: Boolean(f.title),
    q: Boolean(f.q),
  })[g])
}

const joined = text => searchWords(text).join('')

// Does text contain what was typed? Spaces, case, accents and punctuation
// don't count, as in "Find a filter".
export function textMatches(text, query) {
  const wanted = joined(query)
  return !wanted || joined(text).includes(wanted)
}

// The entries every filter but skip lets through (skip: a FILTER_GROUPS
// name, for "if I changed this one" counts).
export function applyFilters(entries, f, skip = null) {
  const title = joined(f.title)
  const q = joined(f.q)
  const narrowed = ratingNarrowed(f)
  const lo = f.rmin ?? RATING_MIN
  const hi = f.rmax ?? RATING_MAX
  const artists = new Set(f.artists)
  return entries.filter(e => {
    if (skip !== 'date' && f.from) {
      const month = e.listenedOn.slice(0, 7)
      if (month < f.from || month > (f.to ?? f.from)) return false
    }
    if (skip !== 'rating' && narrowed) {
      if (e.rating === null || e.rating === undefined) { if (!f.unrated) return false }
      else if (e.rating < lo || e.rating > hi) return false
    }
    if (skip !== 'artist' && artists.size && !artists.has(e.album.artist)) return false
    if (skip !== 'released' && f.rel) {
      const y = e.album.year
      if (!y || y < f.rel[0] || y > f.rel[1]) return false
    }
    if (skip !== 'title' && title && !joined(e.album.title).includes(title)) return false
    if (skip !== 'q' && q && !joined(e.note).includes(q)) return false
    return true
  })
}

// Listens per month: [{ year, counts: 12 numbers }], newest year first,
// every year from the first entry to the last.
export function monthCounts(entries) {
  const byYear = new Map()
  for (const e of entries) {
    const y = Number(e.listenedOn.slice(0, 4))
    const m = Number(e.listenedOn.slice(5, 7))
    if (!byYear.has(y)) byYear.set(y, Array(12).fill(0))
    byYear.get(y)[m - 1] += 1
  }
  if (!byYear.size) return []
  const years = [...byYear.keys()]
  const rows = []
  for (let y = Math.max(...years); y >= Math.min(...years); y -= 1) rows.push({ year: y, counts: byYear.get(y) ?? Array(12).fill(0) })
  return rows
}

// Entries by their own rating: { counts: 20 numbers, 0.5 first; unrated }.
export function ratingCounts(entries) {
  const counts = Array(20).fill(0)
  let unrated = 0
  for (const e of entries) {
    if (e.rating === null || e.rating === undefined) unrated += 1
    else counts[Math.round(e.rating * 2) - 1] += 1
  }
  return { counts, unrated }
}

// Entries by album release year, one count a year from min to max.
export function yearCounts(entries, min, max) {
  const counts = Array(Math.max(0, max - min + 1)).fill(0)
  for (const e of entries) {
    const y = e.album.year
    if (y >= min && y <= max) counts[y - min] += 1
  }
  return counts
}

// The oldest and newest release years among the entries, or null.
export function releaseSpan(entries) {
  const years = entries.map(e => e.album.year).filter(Boolean)
  return years.length ? [Math.min(...years), Math.max(...years)] : null
}

// Every artist in the diary, each with how many of the entries (the ones
// the other filters let through) are theirs; most first, then A–Z. Picked
// artists stay listed even when nothing matches.
export function artistOptions(all, matching) {
  const counts = new Map()
  for (const e of matching) counts.set(e.album.artist, (counts.get(e.album.artist) ?? 0) + 1)
  const names = [...new Set(all.map(e => e.album.artist))]
  return names
    .map(name => ({ value: name, text: name, count: counts.get(name) ?? 0 }))
    .sort((a, b) => b.count - a.count || a.text.localeCompare(b.text))
}

// What the list shows, in numbers.
export function numbers(entries) {
  let highest = null
  for (const e of entries) {
    if (e.rating === null || e.rating === undefined) continue
    if (!highest || e.rating > highest.rating) highest = e // entries come newest first: ties keep the newest
  }
  return {
    listens: entries.length,
    albums: new Set(entries.map(e => e.albumId)).size,
    withNotes: entries.filter(e => e.note).length,
    highest: highest ? { albumId: highest.albumId, title: highest.album.title, rating: highest.rating } : null,
  }
}

const artistKey = artist => String(artist || '').replace(/^the\s+/i, '').toLocaleLowerCase()
const byDate = (a, b) => a.listenedOn.localeCompare(b.listenedOn) || String(a.createdAt).localeCompare(String(b.createdAt))
const VALUES = {
  title: e => e.album.title?.toLocaleLowerCase() || null,
  artist: e => artistKey(e.album.artist) || null,
  released: e => e.album.year || null,
  rating: e => e.rating ?? null,
}

// A sorted copy. Entries with nothing to sort by go last, whichever way
// round; ties go newest listen first.
export function sortEntries(entries, sort = DEFAULT_SORT) {
  const key = isReviewSort(sort) ? sortKey(sort) : DEFAULT_SORT
  const down = reviewSortsDown(isReviewSort(sort) ? sort : DEFAULT_SORT)
  if (key === 'listened') return [...entries].sort((a, b) => (down ? byDate(b, a) : byDate(a, b)))
  const value = VALUES[key]
  return [...entries].sort((a, b) => {
    const x = value(a)
    const y = value(b)
    if (x === null || y === null) return (x === null) - (y === null) || byDate(b, a)
    const order = typeof x === 'number' ? x - y : x.localeCompare(y)
    return (down ? -order : order) || byDate(b, a)
  })
}

// Next to each other, the same album on the same day shares one row.
export function groupEntries(entries) {
  const groups = []
  for (const e of entries) {
    const last = groups.at(-1)
    if (last && last.albumId === e.albumId && last.listenedOn === e.listenedOn) last.entries.push(e)
    else groups.push({ key: e.id, albumId: e.albumId, album: e.album, listenedOn: e.listenedOn, entries: [e] })
  }
  return groups
}
