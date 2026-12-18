import { useEffect, useState } from 'react'
import { RecCard, UndoToast } from './RecCard'
import { apiFetch } from './api'
import { useRecFeedback } from './recFeedback'
import { formatAgo } from './shelf'

// The Recommendations tab. Fetched when the tab first opens: shelf albums get
// recs on that first open (stored for good), other albums wait for the button.
function RecsPanel({ album }) {
  const [state, setState] = useState({ status: 'loading' })

  function load() {
    return apiFetch(`/albums/${album.id}/recs`)
      .then(data => setState(data.recs ? { status: 'done', ...data } : { status: 'empty' }))
      .catch(err => setState({ status: 'error', error: err.message }))
  }

  const { busyId, toast, act, undo } = useRecFeedback(load, error => setState(s => ({ ...s, error })))

  useEffect(() => {
    load()
    // Runs once per album: the panel is keyed by album id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function refresh() {
    setState(s => ({ ...s, status: s.recs ? 'refreshing' : 'loading' }))
    apiFetch(`/albums/${album.id}/recs/refresh`, { method: 'POST' })
      .then(data => setState({ status: 'done', ...data }))
      .catch(err => setState(s => ({ ...s, status: s.recs ? 'done' : 'error', error: err.message })))
  }

  if (state.status === 'loading') {
    return <p className="status" aria-live="polite">Finding recommendations… (the first time takes about 10 seconds)</p>
  }
  if (state.status === 'empty') {
    return (
      <div className="context-empty">
        <p className="status">No recommendations yet for this album.</p>
        <button type="button" className="button" onClick={refresh}>Get recommendations</button>
      </div>
    )
  }
  if (state.status === 'error' && !state.recs) {
    return (
      <p className="status status--error" role="alert">
        {state.error} <button type="button" className="link-button" onClick={load}>Try again</button>
      </p>
    )
  }

  const { recs } = state
  return (
    <div className="recs">
      {recs.length === 0 ? (
        <p className="status">Nothing new to recommend from here: everything found is on your shelf or already answered.</p>
      ) : (
        <ul className="rec-list">
          {recs.map(rec => <RecCard key={rec.id} rec={rec} busy={busyId !== null} onAction={act} />)}
        </ul>
      )}
      {state.error && <p className="status status--error" role="alert">{state.error}</p>}
      <p className="context-meta">
        {state.status === 'refreshing' ? 'Finding new recommendations…' : <>Found {formatAgo(state.generatedAt)}</>}
        {state.status !== 'refreshing' && (
          <> · <button type="button" className="link-button" onClick={refresh}>Refresh recs</button></>
        )}
      </p>
      <UndoToast toast={toast} onUndo={undo} />
    </div>
  )
}

export default RecsPanel
