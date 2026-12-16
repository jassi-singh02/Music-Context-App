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

// Toggles the queue or the collection ('queue' | 'collection'). `entry` is the
// current shelf state, or null when the album isn't saved yet, in which case
// `pick` identifies it. Returns { entry, created, autoArchived }.
export async function toggleAction(action, { entry, pick, sourceType }) {
  if (!entry) {
    const body = { pick, sourceType, queued: action === 'queue', inCollection: action === 'collection' }
    const result = await apiFetch('/shelf', { method: 'POST', body })
    return { entry: result.entry, created: result.created, autoArchived: false }
  }
  const patch = action === 'queue' ? { queued: !entry.queued } : { inCollection: !entry.inCollection }
  const result = await apiFetch(`/shelf/${entry.id}`, { method: 'PATCH', body: patch })
  return { entry: result.entry, created: false, autoArchived: result.autoArchived }
}

// Saves a log entry (fields: { listenedOn | null, rating, note }), creating the
// shelf entry first if needed. Logging takes the album out of the queue unless
// keepInQueue. Returns { entry, created }.
export async function saveLog(fields, { entry, pick, sourceType, keepInQueue = false }) {
  if (!entry) {
    const result = await apiFetch('/shelf', { method: 'POST', body: { pick, sourceType, log: fields } })
    return { entry: result.entry, created: result.created }
  }
  const result = await apiFetch(`/shelf/${entry.id}/log`, { method: 'POST', body: { ...fields, keepInQueue } })
  return { entry: result.entry, created: false }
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

// Queue tags, derived on the server (from slice 1e, plays count too).
export const TAG_LABELS = { new: 'New to you', revisit: 'Revisit' }

// "1991 · Album · 12 tracks" for a search or match candidate.
export function candidateMeta(c) {
  const parts = []
  if (c.year) parts.push(c.year)
  if (c.recordType) parts.push(c.recordType.toLowerCase() === 'album' ? 'Album' : c.recordType)
  if (c.trackCount) parts.push(`${c.trackCount} tracks`)
  return parts.join(' · ')
}
