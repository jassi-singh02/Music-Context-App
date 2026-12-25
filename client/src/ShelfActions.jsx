import { useRef, useState } from 'react'
import { Link } from 'react-router'
import ActionRow from './ActionRow'
import AddChoice from './AddChoice'
import LogForm from './LogForm'
import { inkStamp } from './inkStamp'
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
  const [mode, setMode] = useState(null) // null | 'choose' | 'log'
  const [unverified, setUnverified] = useState(false)
  const root = useRef(null)

  if (entry?.archived) {
    return (
      <div className="shelf-actions">
        <p className="shelf-note">
          Removed from your Collection.
          <Link className="k-tool k-tool--sm" to={`/album/${entry.album?.id ?? entry.albumId}`}>Restore it on the album page</Link>
        </p>
      </div>
    )
  }

  function report(result, meta = {}) {
    if (result.created && result.entry.album && !result.entry.album.verified) setUnverified(true)
    // Stamp before onChange: the album page remounts this row with its new entry.
    const stamp = meta.logged ? 'Logged' : result.created ? (result.entry.queued ? 'Queued' : 'Added') : null
    if (stamp) inkStamp(root.current?.querySelector('.action-row'), stamp)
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
    <div className="shelf-actions" ref={root}>
      <ActionRow entry={entry} busy={busy || mode === 'log'} adding={mode === 'choose'} onAction={handleAction} label={label} />
      {mode === 'choose' && (
        <AddChoice
          label={label}
          busy={busy}
          onQueue={() => run(addAlbum({ pick, sourceType, queued: true }))}
          onCollect={(fields, tags) =>
            addAlbum({ pick, sourceType, log: isEmptyLog(fields) ? null : fields, tags })
              .then(result => report(result, { logged: !isEmptyLog(fields) }))
          }
          onCancel={() => setMode(null)}
        />
      )}
      {error && <p className="status status--error" role="alert">{error}</p>}
      {unverified && entry && (
        <p className="shelf-note" role="status">
          Saved, but no confident match was found.
          <Link className="k-tool k-tool--sm" to={albumLink}>Check the match</Link>
        </p>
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
