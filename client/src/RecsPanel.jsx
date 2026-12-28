import { useEffect, useState } from 'react'
import { RecCard, UndoToast } from './RecCard'
import { apiFetch } from './api'
import { useRecFeedback } from './recFeedback'
import { formatAgo } from './shelf'
import Icon from './icons'
import { useDemo } from './demoContext'

// The Recommendations tab. Fetched when the tab first opens: shelf albums get
// recs on that first open (stored for good), other albums wait for the button.
function RecsPanel({ album }) {
  const demo = useDemo()
  const [state, setState] = useState({ status: 'loading' })

  function show(data) {
    setState(data.recs ? { status: 'done', ...data } : { status: 'empty' })
    // A Dismiss or Not my taste used the last spare: wait for the replacement.
    if (data.toppingUp) {
      apiFetch(`/albums/${album.id}/recs/top-up`)
        .then(next => setState({ status: 'done', ...next, toppingUp: false }))
        .catch(() => setState(s => ({ ...s, toppingUp: false })))
    }
  }

  function load() {
    return apiFetch(`/albums/${album.id}/recs`)
      .then(show)
      .catch(err => setState({ status: 'error', error: err.message }))
  }

  const feedback = useRecFeedback(load, error => setState(s => ({ ...s, error })))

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
        {state.error} <button type="button" className="k-tool k-tool--sm" onClick={load}><Icon name="refresh" size={13} />Try again</button>
      </p>
    )
  }

  // The demo has saved sets for some albums only (server/demo/examples.js).
  if (state.noExamples) return <p className="status">The demo has no saved recommendations for this album.</p>

  const { recs } = state
  return (
    <div className="recs">
      {recs.length === 0 && !state.toppingUp ? (
        <p className="status">Nothing new to recommend from here: everything found is in your Collection or already answered.</p>
      ) : (
        <ul className="rec-list">
          {recs.map(rec => <RecCard key={rec.id} rec={rec} busy={feedback.busyId !== null} feedback={feedback} />)}
          {state.toppingUp && <FetchingCard />}
        </ul>
      )}
      {state.error && <p className="status status--error" role="alert">{state.error}</p>}
      <div className="recs-refresh">
        {state.status === 'refreshing' ? (
          <p className="status" aria-live="polite">{demo ? 'Fetching another saved set…' : 'Asking Claude for a new set…'}</p>
        ) : (
          <button type="button" className="button recs-refresh-button" onClick={refresh}>
            <RefreshIcon /> {demo ? 'Show another saved set' : 'Generate new AI recommendations'}
          </button>
        )}
        <p className="recs-refresh-help">
          {demo
            ? 'Claude wrote these ahead of time. The real app asks it for a new set here.'
            : 'Replaces these with a whole new set from a fresh Claude call. Albums you’ve answered stay answered.'}
          {!demo && state.generatedAt && <> This set was found {formatAgo(state.generatedAt)}.</>}
        </p>
      </div>
      <UndoToast toast={feedback.toast} onUndo={feedback.undo} />
    </div>
  )
}

// Stands in for the replacement while it's fetched.
function FetchingCard() {
  return (
    <li className="rec rec--fetching" aria-live="polite">
      <div className="fetching-cover" aria-hidden="true">
        <span className="fetching-disc" />
      </div>
      <div className="rec-head">
        <p className="result-title">Digging through the crates…</p>
      </div>
      <div className="rec-body">
        <p className="rec-reason">Fetching another album to take that one’s place.</p>
      </div>
    </li>
  )
}

function RefreshIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4" />
    </svg>
  )
}

export default RecsPanel
