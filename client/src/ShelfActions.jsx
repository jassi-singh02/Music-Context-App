import { useState } from 'react'
import { Link } from 'react-router'
import ActionRow from './ActionRow'
import LogForm from './LogForm'
import { apiFetch } from './api'
import { saveLog, toggleAction } from './shelf'

// The action row plus what follows an action: the inline log form, a notice
// when an album leaves everything and goes to the Archive (with Undo), and a
// pointer to the match fixer when an automatic save couldn't be verified.
//
// entry: shelf state or null (then `pick` identifies the album).
// onChange(entry, { created, logged, autoArchived, restored }) after every save.
// onLog: if given, Log calls it instead of opening the inline form (album page).
function ShelfActions({ entry, pick, sourceType, defaultAction = null, label, onChange, onLog }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [logOpen, setLogOpen] = useState(false)
  const [archived, setArchived] = useState(false)
  const [unverified, setUnverified] = useState(false)

  if (entry?.archived && !archived) {
    return (
      <div className="shelf-actions">
        <p className="shelf-note">
          Archived. <Link to={`/album/${entry.album?.id ?? entry.albumId}`}>Restore it from the album page</Link>.
        </p>
      </div>
    )
  }

  function report(result, meta) {
    if (result.created && result.entry.album && !result.entry.album.verified) setUnverified(true)
    setArchived(Boolean(meta.autoArchived))
    onChange?.(result.entry, { created: result.created, ...meta })
  }

  function handleAction(action) {
    setError('')
    if (action === 'log') {
      if (onLog) onLog()
      else setLogOpen(true)
      return
    }
    setBusy(true)
    toggleAction(action, { entry, pick, sourceType })
      .then(result => report(result, { autoArchived: result.autoArchived }))
      .catch(err => setError(err.message))
      .finally(() => setBusy(false))
  }

  function handleUndo() {
    setBusy(true)
    apiFetch(`/shelf/${entry.id}/restore`, { method: 'POST' })
      .then(restored => { setArchived(false); onChange?.(restored, { restored: true }) })
      .catch(err => setError(err.message))
      .finally(() => setBusy(false))
  }

  return (
    <div className="shelf-actions">
      {archived ? (
        <p className="shelf-note" role="status">
          Moved to the Archive: it isn't queued, in your collection, or listened.{' '}
          <button type="button" className="link-button" onClick={handleUndo} disabled={busy}>Undo</button>
        </p>
      ) : (
        <ActionRow entry={entry} defaultAction={defaultAction} busy={busy || logOpen} onAction={handleAction} label={label} />
      )}
      {error && <p className="status status--error" role="alert">{error}</p>}
      {unverified && entry && (
        <p className="shelf-note" role="status">
          Saved, but no confident match was found. <Link to={`/album/${entry.album?.id ?? entry.albumId}`}>Check the match</Link>
        </p>
      )}
      {logOpen && (
        <LogForm
          title={label ? `Log ${label}` : 'Log a listen'}
          submitLabel="Log it"
          queued={Boolean(entry?.queued)}
          onCancel={() => setLogOpen(false)}
          onSubmit={(fields, { keepInQueue }) =>
            saveLog(fields, { entry, pick, sourceType, keepInQueue }).then(result => {
              setLogOpen(false)
              report(result, { logged: true })
            })
          }
        />
      )}
    </div>
  )
}

export default ShelfActions
