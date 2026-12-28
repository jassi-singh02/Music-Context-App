// Shared shelf helpers: the action row's behavior, source labels, formatting.
import { apiFetch } from './api'
import { forgetTags } from './tags'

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

// Add (round 6): puts an album in the Collection, queued ({ queued: true })
// or collected with an optional first log entry and tags ({ log, tags }).
// `pick` identifies an album not saved yet. Returns { entry, created }.
export async function addAlbum({ pick, sourceType, queued = false, log = null, tags = [] }) {
  const body = { pick, sourceType, ...(queued ? { queued: true } : {}), ...(log ? { log } : {}), ...(tags.length ? { tags } : {}) }
  const result = await apiFetch('/shelf', { method: 'POST', body })
  if (tags.length) forgetTags() // new tags belong in every tag box's list
  return { entry: result.entry, created: result.created }
}

// Toggles the queue tag on an album in the Collection. Returns { entry }.
export async function toggleQueue(entry) {
  const result = await apiFetch(`/shelf/${entry.id}`, { method: 'PATCH', body: { queued: !entry.queued } })
  return { entry: result.entry }
}

// Logs a listen (fields: { listenedOn | null, rating, note }). Logging takes
// the album out of the queue unless keepInQueue. Returns { entry }.
export async function logListen(entry, fields, { keepInQueue = false } = {}) {
  const result = await apiFetch(`/shelf/${entry.id}/log`, { method: 'POST', body: { ...fields, keepInQueue } })
  return { entry: result.entry }
}

// A log form left empty (undated, no rating, no note) adds nothing.
export function isEmptyLog(fields) {
  return fields.listenedOn === null && fields.rating === null && !fields.note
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
  if (!code || code === 'Unknown') return null // 'Unknown' is stored only by the demo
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

// "481 plays · ≈48 full listens". Null before the first Last.fm sync, and
// for 0 plays unless showZero (cards stay quiet; the album page says so).
export function formatPlays(entry, { showZero = false } = {}) {
  if (entry.plays === null || entry.plays === undefined) return null
  if (entry.plays === 0) return showZero ? 'No plays on Last.fm' : null
  const plays = `${entry.plays.toLocaleString()} ${entry.plays === 1 ? 'play' : 'plays'}`
  if (entry.fullListens === null || entry.fullListens === undefined) return plays
  return `${plays} · ≈${entry.fullListens.toLocaleString()} full ${entry.fullListens === 1 ? 'listen' : 'listens'}`
}

// "5 minutes ago", "3 hours ago", else a date.
export function formatAgo(iso) {
  if (!iso) return ''
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`
  return formatTimestamp(iso)
}

// "1991 · Album · 12 tracks" for a search or match candidate.
// A search result's facts, each shown in its own box: year, record type, tracks.
export function candidateFacts(c) {
  return [
    c.year,
    c.recordType && (c.recordType.toLowerCase() === 'album' ? 'Album' : c.recordType),
    c.trackCount && `${c.trackCount} tracks`,
  ].filter(Boolean)
}

// The album page for a name you've heard (History, the Listened pile, a rec):
// /album/find matches it, then opens /album/:id.
export function findAlbumPath(artist, title) {
  return `/album/find?${new URLSearchParams({ artist, title })}`
}
