// Shared shelf helpers: the action row's behavior, source labels, formatting.
import { apiFetch } from './api'

export const SOURCE_TYPES = [
  { value: 'friend', label: 'Friend' },
  { value: 'publication', label: 'Publication' },
  { value: 'chart', label: 'Chart' },
  { value: 'forum', label: 'Forum' },
  { value: 'radio', label: 'Radio' },
  { value: 'video', label: 'Video' },
  { value: 'social', label: 'Social' },
  { value: 'shazam', label: 'Shazam' },
  { value: 'ai_rec', label: 'AI rec' },
  { value: 'lastfm', label: 'Last.fm' },
  { value: 'manual', label: 'Manual' },
]

export function sourceLabel(value) {
  return SOURCE_TYPES.find(s => s.value === value)?.label ?? value
}

const LAST_SOURCE_KEY = 'musicConsole.lastSource'

export function lastUsedSource() {
  try {
    return JSON.parse(localStorage.getItem(LAST_SOURCE_KEY)) || { sourceType: 'friend', sourceDetail: '' }
  } catch {
    return { sourceType: 'friend', sourceDetail: '' }
  }
}

export function rememberSource(source) {
  localStorage.setItem(LAST_SOURCE_KEY, JSON.stringify(source))
}

// Runs one action-row action. `entry` is the current shelf state (or null when
// the album isn't saved yet, in which case `pick` identifies it).
// Returns { entry, created, becameDone }.
export async function runAction(action, { entry, pick, defaultStatus = 'to_listen', sourceType }) {
  if (!entry) {
    const body = { pick, sourceType }
    if (action === 'to_listen' || action === 'done') body.status = action
    if (action === 'favorite') body.favorite = true
    if (action === 'deep_dive') Object.assign(body, { status: defaultStatus, deepDive: true })
    const result = await apiFetch('/shelf', { method: 'POST', body })
    return { entry: result.entry, created: result.created, becameDone: false }
  }

  let patch
  if (action === 'to_listen' || action === 'done') {
    if (entry.status === action) return { entry, created: false, becameDone: false }
    patch = { status: action }
  } else if (action === 'favorite') {
    patch = { favorite: !entry.favorite }
  } else {
    patch = { deepDive: !entry.deepDive }
  }
  const updated = await apiFetch(`/shelf/${entry.id}`, { method: 'PATCH', body: patch })
  return { entry: updated, created: false, becameDone: entry.status !== 'done' && updated.status === 'done' }
}

export function todayLocal() {
  const d = new Date()
  const pad = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function formatDate(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

const regionNames = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(undefined, { type: 'region' }) : null

export function countryName(code) {
  if (!code) return null
  try {
    return regionNames?.of(code) ?? code
  } catch {
    return code
  }
}

export function formatRating(rating) {
  return rating === null || rating === undefined ? null : Number(rating).toFixed(1).replace(/\.0$/, '')
}

export function formatTimestamp(iso) {
  return iso ? new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : ''
}

// The Collection's lists. `slug` is the URL segment, `view` the API name.
export const COLLECTION_VIEWS = [
  { slug: 'favorites', view: 'favorites', key: 'favorites', title: 'Favorites' },
  { slug: 'to-listen', view: 'to_listen', key: 'toListen', title: 'To Listen' },
  { slug: 'deep-dive', view: 'deep_dive', key: 'deepDive', title: 'Deep Dive' },
  { slug: 'done', view: 'done', key: 'done', title: 'Done' },
]

// "1991 · Album · 12 tracks" for a search or match candidate.
export function candidateMeta(c) {
  const parts = []
  if (c.year) parts.push(c.year)
  if (c.recordType) parts.push(c.recordType.toLowerCase() === 'album' ? 'Album' : c.recordType)
  if (c.trackCount) parts.push(`${c.trackCount} tracks`)
  return parts.join(' · ')
}
