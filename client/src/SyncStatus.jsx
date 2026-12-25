import { useEffect, useRef, useState } from 'react'
import { apiFetch } from './api'
import { formatAgo } from './shelf'
import Icon from './icons'

const POLL_MS = 3000

// "Plays from Last.fm, synced 3 hours ago · Sync now". The server syncs daily
// on its own; this shows when, and runs one now. onSynced() after a sync
// started here finishes, so the page can reload its plays.
function SyncStatus({ onSynced }) {
  const [status, setStatus] = useState(null)
  const [error, setError] = useState('')
  const timer = useRef(null)
  const watching = useRef(false)

  function poll() {
    return apiFetch('/lastfm/status')
      .then(next => {
        setStatus(next)
        if (next.running) {
          timer.current = setTimeout(poll, POLL_MS)
        } else if (watching.current) {
          watching.current = false
          if (!next.error) onSynced?.()
        }
      })
      .catch(err => setError(err.message))
  }

  useEffect(() => {
    poll()
    return () => clearTimeout(timer.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function syncNow() {
    setError('')
    watching.current = true
    apiFetch('/lastfm/sync', { method: 'POST' })
      .then(next => {
        setStatus(next)
        clearTimeout(timer.current)
        timer.current = setTimeout(poll, POLL_MS)
      })
      .catch(err => setError(err.message))
  }

  if (error) return <p className="sync-status status--error" role="alert">{error}</p>
  if (!status) return null

  const button = (
    <button type="button" className="k-tool k-tool--sm" onClick={syncNow} disabled={status.running}>
      <Icon name="sync" size={14} />{status.error ? 'Try again' : 'Sync now'}
    </button>
  )
  return (
    <div className="sync-status" aria-live="polite">
      {status.running ? (
        <span>Syncing your Last.fm library… (under a minute)</span>
      ) : (
        <>
          <span>
            {status.syncedAt
              ? `Plays from Last.fm, synced ${formatAgo(status.syncedAt)}.`
              : 'Plays appear after the first Last.fm sync.'}
            {status.error && ` The last sync failed: ${status.error}`}
          </span>
          {button}
        </>
      )}
    </div>
  )
}

export default SyncStatus
