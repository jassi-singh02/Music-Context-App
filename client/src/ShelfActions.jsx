import { useState } from 'react'
import { Link } from 'react-router'
import ActionRow from './ActionRow'
import LogForm from './LogForm'
import { addAlbum, isEmptyLog, logListen, toggleQueue } from './shelf'

// The action row plus what follows it: Add's choice (Queue or Collect, with
// Collect's optional rating, note and date), the inline log form, and a
// pointer to the match fixer when an automatic save couldn't be verified.
//
// entry: shelf state or null (then `pick` identifies the album).
// onChange(entry, { created, logged }) after every save.
// onLog: if given, Log calls it instead of opening the inline form (album page).
function ShelfActions({ entry, pick, sourceType, label, onChange, onLog }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [mode, setMode] = useState(null) // null | 'choose' | 'collect' | 'log'
  const [unverified, setUnverified] = useState(false)

  if (entry?.archived) {
    return (
      <div className="shelf-actions">
        <p className="shelf-note">
          Removed from your Collection. <Link to={`/album/${entry.album?.id ?? entry.albumId}`}>Restore it from the album page</Link>.
        </p>
      </div>
    )
  }

  function report(result, meta = {}) {
    if (result.created && result.entry.album && !result.entry.album.verified) setUnverified(true)
    setMode(null)
    onChange?.(result.entry, { created: Boolean(result.created), ...meta })
  }

  function run(promise, meta) {
    setBusy(true)
    setError('')
    return promise
      .then(result => report(result, meta))
      .catch(err => setError(err.message))
      .finally(() => setBusy(false))
  }

  function handleAction(action) {
    setError('')
    if (action === 'add') setMode(mode ? null : 'choose')
    else if (action === 'queue') run(toggleQueue(entry))
    else if (action === 'log') {
      if (onLog) onLog()
      else setMode('log')
    }
  }

  const albumLink = entry && `/album/${entry.album?.id ?? entry.albumId}`

  return (
    <div className="shelf-actions">
      <ActionRow entry={entry} busy={busy || mode === 'collect' || mode === 'log'} adding={mode === 'choose'} onAction={handleAction} label={label} />
      {mode === 'choose' && (
        <div className="add-choice" role="group" aria-label={label ? `Add ${label}` : 'Add'}>
          <button type="button" className="button" disabled={busy}
            onClick={() => run(addAlbum({ pick, sourceType, queued: true }))}>
            Queue <span className="add-choice-hint">to listen to</span>
          </button>
          <button type="button" className="button" disabled={busy} onClick={() => setMode('collect')}>
            Collect <span className="add-choice-hint">heard it, keep it</span>
          </button>
          <button type="button" className="link-button" onClick={() => setMode(null)} disabled={busy}>Cancel</button>
        </div>
      )}
      {error && <p className="status status--error" role="alert">{error}</p>}
      {unverified && entry && (
        <p className="shelf-note" role="status">
          Saved, but no confident match was found. <Link to={albumLink}>Check the match</Link>
        </p>
      )}
      {mode === 'collect' && (
        <LogForm
          title={label ? `Collect ${label}: rating, note, date and tags are optional` : 'Collect: rating, note, date and tags are optional'}
          submitLabel="Collect"
          startUndated
          withTags
          onCancel={() => setMode(null)}
          onSubmit={(fields, { tags }) =>
            addAlbum({ pick, sourceType, log: isEmptyLog(fields) ? null : fields, tags })
              .then(result => report(result, { logged: !isEmptyLog(fields) }))
          }
        />
      )}
      {mode === 'log' && entry && (
        <LogForm
          title={label ? `Log ${label}` : 'Log a listen'}
          submitLabel="Log it"
          queued={Boolean(entry.queued)}
          onCancel={() => setMode(null)}
          onSubmit={(fields, { keepInQueue }) =>
            logListen(entry, fields, { keepInQueue }).then(result => report(result, { logged: true }))
          }
        />
      )}
    </div>
  )
}

export default ShelfActions
