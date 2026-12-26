import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { SpotifyIcon, CloseButton } from '../icons'
import { formatWhen, setShelfSync, syncShelfNow } from '../spotify'

// The Spotify switch for one shelf (Manage your shelves, and the shelf's
// panel). Turning it on makes or reuses the playlist and syncs right away.
export function SyncSwitch({ shelfKey, title, sync, disabled = false, onError }) {
  const [busy, setBusy] = useState(false)
  const on = Boolean(sync?.enabled)
  return (
    <label className={`sync-switch${on ? ' is-on' : ''}`} title={disabled ? undefined : `Keep ${title} as a Spotify playlist`}>
      <input type="checkbox" role="switch" checked={on} disabled={disabled || busy}
        onChange={e => {
          setBusy(true)
          onError?.('')
          setShelfSync(shelfKey, e.target.checked)
            .catch(err => onError?.(err.message))
            .finally(() => setBusy(false))
        }} />
      <span className="sync-switch-track" aria-hidden="true" />
      <span className="sync-switch-label">{busy ? (on ? 'Stopping…' : 'Syncing…') : 'Spotify'}</span>
      <span className="visually-hidden"> playlist for {title}</span>
    </label>
  )
}

function chipState(sync, connected) {
  if (sync.removed) return { tone: 'warn', text: 'Removed in Spotify · Sync again?' }
  if (!connected) return { tone: 'muted', text: 'Paused' }
  if (sync.lastError) return { tone: 'warn', text: 'Sync problem' }
  if (!sync.lastSyncedAt) return { tone: 'ok', text: 'Syncing…' }
  const counts = sync.trackCount === sync.albumCount
    ? `${sync.albumCount.toLocaleString()}`
    : `${sync.trackCount.toLocaleString()} of ${sync.albumCount.toLocaleString()}`
  return { tone: 'ok', text: `Synced · ${counts}` }
}

// In a synced shelf's head: "● Synced · 21 of 24", opening a panel with the
// switch, Open in Spotify, Sync now, when it last synced and the albums
// Spotify doesn't have. A playlist deleted in Spotify offers to sync again.
export function SpotifyShelfChip({ shelfKey, title, sync, connected }) {
  const dialog = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!sync || (!sync.enabled && !sync.removed)) return null
  const state = chipState(sync, connected)

  function act(work) {
    setBusy(true)
    setError('')
    return work().catch(err => setError(err.message)).finally(() => setBusy(false))
  }

  if (sync.removed) {
    return (
      <button type="button" className="k-chip spotify-chip spotify-chip--warn" disabled={busy || !connected}
        onClick={() => act(() => setShelfSync(shelfKey, true))}
        title={error || 'The playlist was deleted in Spotify. Sync again makes a new one.'}>
        <SpotifyIcon size={13} />{busy ? 'Syncing…' : state.text}
      </button>
    )
  }

  return (
    <>
      <button type="button" className={`k-chip spotify-chip spotify-chip--${state.tone}`}
        onClick={() => { setError(''); dialog.current.showModal() }} aria-haspopup="dialog">
        <span className="spotify-chip-dot" aria-hidden="true" />{state.text}
      </button>
      <dialog ref={dialog} className="manage-tags spotify-shelf" aria-labelledby={`spotify-${shelfKey}`}
        onClick={e => { if (e.target === dialog.current) dialog.current.close() }}>
        <div className="manage-tags-head">
          <h3 className="shelf-title" id={`spotify-${shelfKey}`}><SpotifyIcon size={18} />{title} on Spotify</h3>
          <CloseButton onClick={() => dialog.current.close()} />
        </div>
        <p className="shelf-subtitle">
          A private playlist with one track per album, in this shelf’s order. It follows the shelf:
          edits made in Spotify are undone at the next sync.
        </p>
        <div className="spotify-shelf-actions">
          <SyncSwitch shelfKey={shelfKey} title={title} sync={sync} onError={setError} />
          {sync.playlistUrl && (
            <a className="button" href={sync.playlistUrl} target="_blank" rel="noreferrer">
              <SpotifyIcon size={14} />Open in Spotify
            </a>
          )}
          <button type="button" className="button" disabled={busy || !connected} onClick={() => act(() => syncShelfNow(shelfKey))}>
            {busy ? 'Syncing…' : 'Sync now'}
          </button>
        </div>
        <p className="spotify-shelf-meta">
          {!connected && 'Paused: Spotify is disconnected. '}
          {sync.lastSyncedAt ? `Last synced ${formatWhen(sync.lastSyncedAt)}.` : 'Not synced yet.'}
        </p>
        {(error || sync.lastError) && <p className="status status--error" role="alert">{error || sync.lastError}</p>}
        {sync.unmatched.length > 0 && (
          <>
            <h4 className="spotify-shelf-subhead">Not on Spotify ({sync.unmatched.length})</h4>
            <p className="spotify-shelf-meta">Left out of the playlist. If Spotify does have one, pick it on its album page.</p>
            <ul className="spotify-shelf-missing">
              {sync.unmatched.map(a => (
                <li key={a.id}>
                  <Link to={`/album/${a.id}`} onClick={() => dialog.current.close()}>{a.title}</Link>
                  <span> · {a.artist}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </dialog>
    </>
  )
}
