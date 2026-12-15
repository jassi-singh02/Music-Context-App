import { useState } from 'react'
import { Link } from 'react-router'
import ActionRow from './ActionRow'
import Cover from './Cover'
import LogForm from './LogForm'
import { apiFetch } from './api'
import { formatRating, formatTimestamp, runAction, sourceLabel } from './shelf'

function entryMeta(entry, view) {
  const source = [sourceLabel(entry.sourceType), entry.sourceDetail].filter(Boolean).join(' · ')
  if (view === 'done') return [entry.doneAt && `Done ${formatTimestamp(entry.doneAt)}`, source].filter(Boolean).join(' · ')
  return [source, `Added ${formatTimestamp(entry.addedAt)}`].join(' · ')
}

// One saved album in a Collection list. Actions save right away; the parent
// reloads afterwards, since an action can move the album to another list.
// Marking To Listen -> Done first offers to log the listen, in place.
function EntryRow({ entry, view, onChanged }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [justDone, setJustDone] = useState(null) // the updated entry while the log prompt is open

  const shown = justDone ?? entry
  const { album } = shown

  function handleAction(action) {
    setBusy(true)
    setError('')
    runAction(action, { entry: shown })
      .then(result => {
        if (result.becameDone) setJustDone(result.entry)
        else onChanged()
      })
      .catch(err => setError(err.message))
      .finally(() => setBusy(false))
  }

  function closePrompt() {
    setJustDone(null)
    onChanged()
  }

  return (
    <li className="result">
      <div className="result-row">
        <Cover src={album.coverUrl} />
        <div className="result-info">
          <p className="result-title"><Link to={`/album/${shown.id}`}>{album.title}</Link></p>
          <p className="result-artist">{album.artist}</p>
          <p className="result-meta">
            {entryMeta(shown, view)}
            {shown.currentRating !== null && <span className="badge badge--rating">{formatRating(shown.currentRating)}</span>}
            {!album.verified && <span className="badge badge--unverified">unverified</span>}
          </p>
        </div>
        <ActionRow entry={shown} busy={busy || Boolean(justDone)} onAction={handleAction} label={album.title} />
      </div>
      {error && <p className="status status--error" role="alert">{error}</p>}
      {justDone && (
        <LogForm
          title={`Marked done. Log this listen of ${album.title}?`}
          submitLabel="Log it"
          onCancel={closePrompt}
          onSubmit={fields => apiFetch(`/shelf/${shown.id}/log`, { method: 'POST', body: fields }).then(closePrompt)}
        />
      )}
    </li>
  )
}

export default EntryRow
