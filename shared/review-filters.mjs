// Reviews' filters, sorts and counts. The page loads every Collection album
// with a log entry and does all of this in the browser, as Browse all does.
// Plain functions with no React, so the server's tests can cover them.
//
// An album (server/lib/log-rules.js) is { albumId, album: { artist, title,
// year, coverUrl }, review: its most recent entry with a rating and a note,
// latest: its most recent entry with a rating, listens: ['YYYY-MM-DD', ...],
// every listen logged }. An entry is { id, listenedOn, rating, note,
// createdAt }; review and latest are null without one.
//
// The list has a row per rated album: its review, else its latest rating.
//
// Filters f: { all: rated albums without a review too, from, to: 'YYYY-MM'
// or null (a month you logged the album in), rmin, rmax: halves 0.5–10 (null
// is the end of the scale), artists: [names], rel: [from, to] album release
// years or null, title: text in the album title, q: text in the note, sort }.
import { searchWords } from './filter-search.mjs'

export const RATING_MIN = 0.5
export const RATING_MAX = 10
export const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

// [sort, name, reversed name, newest/highest first?]. Click a column to
// sort by it; again to turn it round (a leading "-").
export const REVIEW_SORTS = [
  ['reviewed', 'Newest first', 'Oldest first', true],
  ['title', 'Album A–Z', 'Album Z–A', false],
  ['artist', 'Artist A–Z', 'Artist Z–A', false],
  ['released', 'Released, newest first', 'Released, oldest first', true],
  ['rating', 'Highest rated', 'Lowest rated', true],
]
export const DEFAULT_SORT = 'reviewed'

const sortKey = sort => String(sort).replace(/^-/, '')
const isReversed = sort => String(sort).startsWith('-')
const sortRow = sort => REVIEW_SORTS.find(([key]) => key === sortKey(sort))
export const isReviewSort = sort => typeof sort === 'string' && Boolean(sortRow(sort))
export const reverseReviewSort = sort => (isReversed(sort) ? sortKey(sort) : `-${sort}`)
export const reviewSortName = sort => { const [, name, reversed] = sortRow(sort) ?? REVIEW_SORTS[0]; return isReversed(sort) ? reversed : name }
export const reviewSortsDown = sort => Boolean((sortRow(sort) ?? REVIEW_SORTS[0])[3]) !== isReversed(sort)

// The filter groups, for applyFilters' skip and for chips. (all has its own
// chip and isn't one of them: skip 'review' leaves it out.)
export const FILTER_GROUPS = ['date', 'rating', 'artist', 'released', 'title', 'q']

export function emptyFilters() {
  return { all: false, from: null, to: null, rmin: null, rmax: null, artists: [], rel: null, title: '', q: '', sort: DEFAULT_SORT }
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
  f.all = params.get('all') === '1'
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
  if (f.all) params.set('all', '1')
  if (f.from) {
    params.set('from', f.from)
    if (f.to && f.to !== f.from) params.set('to', f.to)
  }
  if (f.rmin !== null && f.rmin !== RATING_MIN) params.set('rmin', String(f.rmin))
  if (f.rmax !== null && f.rmax !== RATING_MAX) params.set('rmax', String(f.rmax))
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

// The entry an album's row shows.
export const shownEntry = a => a.review ?? a.latest

// The day an entry is from: its listen date, else the day it was written
// (the reader's own day: createdAt is an instant).
export function entryDay(entry) {
  if (entry.listenedOn) return entry.listenedOn
  const d = new Date(entry.createdAt)
  const pad = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const inMonths = (day, f) => day.slice(0, 7) >= f.from && day.slice(0, 7) <= (f.to ?? f.from)

// The listens in the months picked, oldest first; every one with none picked.
export const listensIn = (a, f) => (f.from ? a.listens.filter(day => inMonths(day, f)) : [...a.listens]).sort()

// The albums every filter but skip lets through. skip: FILTER_GROUPS names,
// for "if I changed this one" counts, or 'review' for every logged album,
// rated or not (what the calendar and the listens count).
export function applyFilters(albums, f, skip = []) {
  const skipped = new Set([skip].flat())
  const title = joined(f.title)
  const q = joined(f.q)
  const narrowed = ratingNarrowed(f)
  const lo = f.rmin ?? RATING_MIN
  const hi = f.rmax ?? RATING_MAX
  const artists = new Set(f.artists)
  return albums.filter(a => {
    if (!skipped.has('review') && !(f.all ? a.latest : a.review)) return false
    if (!skipped.has('date') && f.from && !a.listens.some(day => inMonths(day, f))) return false
    // By the album's current rating, as the ratings histogram counts it.
    if (!skipped.has('rating') && narrowed && !(a.latest && a.latest.rating >= lo && a.latest.rating <= hi)) return false
    if (!skipped.has('artist') && artists.size && !artists.has(a.album.artist)) return false
    if (!skipped.has('released') && f.rel) {
      const y = a.album.year
      if (!y || y < f.rel[0] || y > f.rel[1]) return false
    }
    if (!skipped.has('title') && title && !joined(a.album.title).includes(title)) return false
    if (!skipped.has('q') && q && !joined(shownEntry(a)?.note).includes(q)) return false
    return true
  })
}

// Listens per month: [{ year, counts: 12 numbers }], newest year first,
// every year from the first listen to the last.
export function monthCounts(albums) {
  const byYear = new Map()
  for (const day of albums.flatMap(a => a.listens)) {
    const y = Number(day.slice(0, 4))
    const m = Number(day.slice(5, 7))
    if (!byYear.has(y)) byYear.set(y, Array(12).fill(0))
    byYear.get(y)[m - 1] += 1
  }
  if (!byYear.size) return []
  const years = [...byYear.keys()]
  const rows = []
  for (let y = Math.max(...years); y >= Math.min(...years); y -= 1) rows.push({ year: y, counts: byYear.get(y) ?? Array(12).fill(0) })
  return rows
}

// Albums by their current rating: 20 numbers, 0.5 first.
export function ratingCounts(albums) {
  const counts = Array(20).fill(0)
  for (const a of albums) if (a.latest) counts[Math.round(a.latest.rating * 2) - 1] += 1
  return counts
}

// Albums by release year, one count a year from min to max.
export function yearCounts(albums, min, max) {
  const counts = Array(Math.max(0, max - min + 1)).fill(0)
  for (const a of albums) {
    const y = a.album.year
    if (y >= min && y <= max) counts[y - min] += 1
  }
  return counts
}

// The oldest and newest release years among the albums, or null.
export function releaseSpan(albums) {
  const years = albums.map(a => a.album.year).filter(Boolean)
  return years.length ? [Math.min(...years), Math.max(...years)] : null
}

// Every artist, each with how many of the matching albums (the ones the
// other filters let through) are theirs; most first, then A–Z. Picked
// artists stay listed even when nothing matches.
export function artistOptions(all, matching) {
  const counts = new Map()
  for (const a of matching) counts.set(a.album.artist, (counts.get(a.album.artist) ?? 0) + 1)
  const names = [...new Set(all.map(a => a.album.artist))]
  return names
    .map(name => ({ value: name, text: name, count: counts.get(name) ?? 0 }))
    .sort((a, b) => b.count - a.count || a.text.localeCompare(b.text))
}

// In numbers, for the filters that are on. listens and albums count every
// dated entry, whether or not the album is rated; reviews are albums.
export function numbers(all, f) {
  const logged = applyFilters(all, f, 'review').map(a => listensIn(a, f).length).filter(Boolean)
  let highest = null
  for (const a of sortAlbums(applyFilters(all, f))) {
    const { rating } = shownEntry(a)
    if (!highest || rating > highest.rating) highest = { albumId: a.albumId, title: a.album.title, rating } // ties keep the newest
  }
  return {
    listens: logged.reduce((sum, n) => sum + n, 0),
    albums: logged.length,
    reviews: applyFilters(all, { ...f, all: false }).length,
    highest,
  }
}

const artistKey = artist => String(artist || '').replace(/^the\s+/i, '').toLocaleLowerCase()
const byDate = (a, b) => {
  const [x, y] = [shownEntry(a), shownEntry(b)]
  return entryDay(x).localeCompare(entryDay(y)) || String(x.createdAt).localeCompare(String(y.createdAt))
}
const VALUES = {
  title: a => a.album.title?.toLocaleLowerCase() || null,
  artist: a => artistKey(a.album.artist) || null,
  released: a => a.album.year || null,
  rating: a => shownEntry(a).rating,
}

// A sorted copy of the list's albums. Ones with nothing to sort by go last,
// whichever way round; ties go newest first.
export function sortAlbums(albums, sort = DEFAULT_SORT) {
  const key = isReviewSort(sort) ? sortKey(sort) : DEFAULT_SORT
  const down = reviewSortsDown(isReviewSort(sort) ? sort : DEFAULT_SORT)
  if (key === DEFAULT_SORT) return [...albums].sort((a, b) => (down ? byDate(b, a) : byDate(a, b)))
  const value = VALUES[key]
  return [...albums].sort((a, b) => {
    const x = value(a)
    const y = value(b)
    if (x === null || y === null) return (x === null) - (y === null) || byDate(b, a)
    const order = typeof x === 'number' ? x - y : x.localeCompare(y)
    return (down ? -order : order) || byDate(b, a)
  })
}

// How far into a note a match can start and still be seen in the row's two
// lines, and how much to show before it.
const PREVIEW_REACH = 60
const PREVIEW_LEAD = 24

// A note as its row starts it: from the top, or from just before what you
// searched for when that's further in.
export function notePreview(note, q) {
  const text = String(note ?? '')
  const wanted = joined(q)
  if (!wanted) return text
  // The note as search sees it, with where each letter came from.
  let seen = ''
  const from = []
  let at = 0
  for (const char of text) {
    const part = joined(char)
    for (let i = 0; i < part.length; i += 1) from.push(at)
    seen += part
    at += char.length
  }
  const hit = seen.indexOf(wanted)
  if (hit < 0 || from[hit] <= PREVIEW_REACH) return text
  // Back to the start of a word, but not through a very long one.
  let start = from[hit] - PREVIEW_LEAD
  while (start > from[hit] - PREVIEW_REACH && /\S/.test(text[start - 1])) start -= 1
  return `…${text.slice(start).trimStart()}`
}
