// The Collection's shelves: plain functions over the albums from
// GET /api/collection. Built-in shelves are computed here; saved shelves
// (R6e) are your own rules, stored, and turned into shelves by savedShelf.
// Each shelf: { id, title, subtitle, filter(album, now), sort(a, b),
// browseQuery, meta?(album), style? } — meta is the card's one line, when the
// shelf has its own; style 'spines' files it spine-out (default: ledge).

export const TOP_SHELF_MAX = 20
export const LEDGE_MAX = 8 // covers on a face-out ledge
export const SPINES_MAX = 20 // spines on a spine shelf
export const RECENT_DAYS = 30
export const STALE_MIN_PLAYS = 50
export const STALE_MONTHS = 6
export const PARTIAL_MIN_PLAYS = 30
export const PARTIAL_MAX_SHARE = 0.5
export const STYLE_SHELVES = 2

import { comparatorFor, describeFilters, matchesFilters } from './browse'

const DAY_MS = 24 * 60 * 60 * 1000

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
  subtitle: 'Albums you wrote about, newest first',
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

// A saved shelf ({ id, name, filters, sort }) as a shelf row. See all opens
// Browse all with its rules, sort and id, where changes can update it.
export function savedShelf(saved, tagNames) {
  const rules = describeFilters(saved.filters, tagNames)
  return {
    id: `saved:${saved.id}`,
    savedId: saved.id,
    title: saved.name,
    subtitle: rules === saved.name ? 'Your shelf' : `Your shelf · ${rules}`,
    filter: album => matchesFilters(album, saved.filters),
    sort: comparatorFor(saved.sort, { tagIds: saved.filters.tag || [] }),
    browseQuery: { ...saved.filters, sort: saved.sort, sortChosen: true, saved: saved.id },
    style: saved.style ?? 'ledge',
  }
}

// Every shelf by id, for "See all" (Browse all's shelf filter) and "Only
// from". Saved shelves (already built with savedShelf) come right after Queue.
export function allShelves(albums, saved = []) {
  return [
    topShelf, queueShelf, ...saved, recentlyAdded, rated, reviewed, notInAWhile, heardPart,
    ...topStyles(albums, STYLE_SHELVES).map(([style]) => styleShelf(style)),
  ]
}

export function shelfById(albums, id) {
  return allShelves(albums).find(s => s.id === id) ?? null
}

// Shelves with their albums, in order. Empty shelves are left out (the Top
// shelf is kept so it can be filled), and so are the scrobble shelves until
// the history has synced.
export function buildShelves(albums, { scrobblesReady, saved = [], now = new Date() }) {
  return allShelves(albums, saved)
    .filter(shelf => !shelf.needsScrobbles || scrobblesReady)
    .map(shelf => {
      const items = albums.filter(a => shelf.filter(a, now)).sort(shelf.sort)
      return { shelf, items, total: items.length }
    })
    .filter(({ shelf, total }) => total > 0 || shelf.id === 'top')
}
