// Reviews' filters for the page: the shared logic (shared/review-filters.mjs)
// plus the words the page shows for them.
import { formatRating } from '../shelf'
import {
  RATING_MIN, RATING_MAX, emptyFilters, ratingNarrowed, reviewSortName, reverseReviewSort, reviewSortsDown,
} from '../../../shared/review-filters.mjs'

export * from '../../../shared/review-filters.mjs'

export const SORT_RULES = { sortName: reviewSortName, reverseSort: reverseReviewSort, sortsDown: reviewSortsDown }

const monthDate = ym => new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1)
const monthShort = ym => monthDate(ym).toLocaleDateString(undefined, { month: 'short' })
export const monthLong = ym => monthDate(ym).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
export const monthKey = (year, monthIndex) => `${year}-${String(monthIndex + 1).padStart(2, '0')}`

// "Nov 2026", "Nov–Dec 2026", "Dec 2025 – Feb 2026", "2026" (a whole year).
export function dateLabel(from, to = from) {
  if (!from) return ''
  const [fy, ty] = [from.slice(0, 4), to.slice(0, 4)]
  if (fy === ty && from.endsWith('-01') && to.endsWith('-12')) return fy
  if (from === to) return `${monthShort(from)} ${fy}`
  if (fy === ty) return `${monthShort(from)}–${monthShort(to)} ${fy}`
  return `${monthShort(from)} ${fy} – ${monthShort(to)} ${ty}`
}

// "7–9.5", "9–10", "or unrated" when kept.
export function ratingLabel(f) {
  if (!ratingNarrowed(f)) return ''
  const lo = f.rmin ?? RATING_MIN
  const hi = f.rmax ?? RATING_MAX
  const span = lo === hi ? formatRating(lo) : `${formatRating(lo)}–${formatRating(hi)}`
  return f.unrated ? `${span} or unrated` : span
}

export const yearsLabel = ([lo, hi]) => (lo === hi ? String(lo) : `${lo}–${hi}`)

// The filters that are on, each a chip that takes it off. The notes search
// has its own box in sight, so it gets no chip.
export function chips(f) {
  const list = []
  if (f.from) list.push({ key: 'date', text: `Listened ${dateLabel(f.from, f.to)}`, patch: { from: null, to: null } })
  if (ratingNarrowed(f)) list.push({ key: 'rating', text: `Rated ${ratingLabel(f)}`, patch: { rmin: null, rmax: null, unrated: false } })
  for (const a of f.artists) list.push({ key: `artist:${a}`, text: a, patch: { artists: f.artists.filter(x => x !== a) } })
  if (f.rel) list.push({ key: 'released', text: `Released ${yearsLabel(f.rel)}`, patch: { rel: null } })
  if (f.title) list.push({ key: 'title', text: `Album: “${f.title}”`, patch: { title: '' } })
  return list
}

// Everything off, sort kept.
export const clearedFilters = f => ({ ...emptyFilters(), sort: f.sort })
