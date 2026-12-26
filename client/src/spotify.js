import { useEffect, useState } from 'react'
import { apiFetch } from './api'

// Your Spotify connection (Phase 3, S3): its status, synced shelves and the
// library backfill. Anything that changes them announces it, so the account
// menu, the banner and the shelf chips refetch together.
export const SPOTIFY_CHANGED = 'spotify-changed'
export const CONNECT_HREF = '/api/spotify/login'

export function announceSpotify() {
  window.dispatchEvent(new Event(SPOTIFY_CHANGED))
}

// One request for every component that asks at the same moment.
let statusRequest = null
function fetchStatus() {
  if (!statusRequest) {
    statusRequest = apiFetch('/spotify/status').finally(() => setTimeout(() => { statusRequest = null }, 0))
  }
  return statusRequest
}

// { configured, status: 'disconnected' | 'connected' | 'expired', connected,
//   displayName, loginEnds, endingSoon, pausedUntil, backfilledAt, library }
// or null until it loads (and when the server has no database).
export function useSpotifyStatus() {
  const [status, setStatus] = useState(null)
  useEffect(() => {
    let cancelled = false
    const load = () => fetchStatus().then(s => { if (!cancelled) setStatus(s) }).catch(() => {})
    load()
    window.addEventListener(SPOTIFY_CHANGED, load)
    return () => { cancelled = true; window.removeEventListener(SPOTIFY_CHANGED, load) }
  }, [])
  return status
}

// Every syncable shelf with its playlist state, keyed by shelf key
// (queue, top, …, saved:<id>). Loads only while active.
export function useSpotifyPlaylists(active) {
  const [shelves, setShelves] = useState(null)
  useEffect(() => {
    if (!active) return undefined
    let cancelled = false
    const load = () => apiFetch('/spotify/playlists')
      .then(data => { if (!cancelled) setShelves(new Map(data.shelves.map(s => [s.key, s]))) })
      .catch(() => {})
    load()
    window.addEventListener(SPOTIFY_CHANGED, load)
    return () => { cancelled = true; window.removeEventListener(SPOTIFY_CHANGED, load) }
  }, [active])
  return shelves
}

const announced = promise => promise.then(result => { announceSpotify(); return result })
const shelfPath = key => `/spotify/playlists/${encodeURIComponent(key)}`

export const setShelfSync = (key, enabled) => announced(apiFetch(shelfPath(key), { method: 'PUT', body: { enabled } }))
export const syncShelfNow = key => announced(apiFetch(`${shelfPath(key)}/sync`, { method: 'POST' }))
export const disconnectSpotify = () => announced(apiFetch('/spotify', { method: 'DELETE' }))
export const backfillLibrary = () => announced(apiFetch('/spotify/library/backfill', { method: 'POST' }))

// Spotify answered a 429 with a long Retry-After: every call, Connect's
// included, waits until then.
export function isPaused(status) {
  return Boolean(status?.pausedUntil && new Date(status.pausedUntil).getTime() > Date.now())
}

export function formatWhen(iso) {
  if (!iso) return ''
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

export function formatDay(iso) {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}
