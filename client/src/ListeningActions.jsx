import { useState } from 'react'
import { Link } from 'react-router'
import ActionRow from './ActionRow'
import LogForm from './LogForm'
import { apiFetch } from './api'
import { runAction } from './shelf'

// Action row for one Last.fm chart album. Defaults to Done (you've played it),
// with source Last.fm. `entry` is its shelf state, or null when not saved.
function ListeningActions({ artist, title, entry, onEntry }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [unverified, setUnverified] = useState(false)
  const [logPrompt, setLogPrompt] = useState(false)

  if (entry?.archived) {
    return (
      <p className="listening-note">
        Archived. <Link to={`/album/${entry.id}`}>Restore it from the album page</Link>.
      </p>
    )
  }

  function handleAction(action) {
    setBusy(true)
    setError('')
    runAction(action, { entry, pick: { source: 'lastfm', artist, title }, defaultStatus: 'done', sourceType: 'lastfm' })
      .then(result => {
        onEntry(result.entry)
        if (result.created && !result.entry.album.verified) setUnverified(true)
        if (result.becameDone) setLogPrompt(true)
      })
      .catch(err => setError(err.message))
      .finally(() => setBusy(false))
  }

  return (
    <div className="listening-actions">
      <ActionRow entry={entry} defaultStatus="done" busy={busy} onAction={handleAction} label={title} />
      {error && <p className="status status--error" role="alert">{error}</p>}
      {unverified && entry && (
        <p className="listening-note" role="status">
          Saved, but no confident match was found.{' '}
          <Link to={`/album/${entry.id}`}>Check the match</Link>
        </p>
      )}
      {logPrompt && entry && (
        <LogForm
          title="Marked done. Log this listen?"
          submitLabel="Log it"
          onCancel={() => setLogPrompt(false)}
          onSubmit={fields => apiFetch(`/shelf/${entry.id}/log`, { method: 'POST', body: fields }).then(() => setLogPrompt(false))}
        />
      )}
    </div>
  )
}

export default ListeningActions
