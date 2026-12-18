import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import Cover from './Cover'
import { apiFetch } from './api'
import { formatAgo } from './shelf'

const ICONS = {
  save: <path d="M12 5v14M5 12h14" />,
  later: <><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></>,
  heard: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  dismiss: <path d="M6 6l12 12M18 6L6 18" />,
  not_my_taste: <path d="M7 4v10M7 14l3.5 6c1.4 0 2.5-1.1 2.5-2.5V15h4.6a2 2 0 0 0 2-2.3l-1.1-6.5A2 2 0 0 0 16.5 4H7M4 4h3v10H4z" />,
}

const ACTIONS = [
  { action: 'save', label: 'Save to Queue', done: 'Saved to your Queue' },
  { action: 'later', label: 'Later (back in 30 days)', done: 'Snoozed for 30 days' },
  { action: 'heard', label: 'Already heard it', done: 'Logged as heard before' },
  { action: 'dismiss', label: 'Dismiss', done: 'Dismissed' },
  { action: 'not_my_taste', label: 'Not my taste', done: 'Marked not my taste' },
]

function Icon({ name }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  )
}

// "sampled" (plays but not one full listen) or "≈3 full listens".
function listenNote(rec) {
  if (!rec.plays) return null
  if (!rec.fullListens) return 'sampled'
  return `≈${rec.fullListens} full ${rec.fullListens === 1 ? 'listen' : 'listens'}`
}

function RecCard({ rec, busy, onAction }) {
  const { album } = rec
  const note = listenNote(rec)
  const title = rec.verified && album.id
    ? <Link to={`/album/${album.id}`}>{album.title}</Link>
    : album.title
  return (
    <li className={`rec${rec.verified ? '' : ' rec--unverified'}`}>
      <Cover src={album.coverUrl} />
      <div className="rec-info">
        <p className="result-title">{title}</p>
        <p className="result-artist">{album.artist}</p>
        <p className="result-meta">
          {[album.year, rec.source === 'lastfm' ? 'Last.fm similar artists' : 'Claude'].filter(Boolean).join(' · ')}
          {note && <span className="badge">{note}</span>}
          {!rec.verified && <span className="badge badge--unverified">Unverified</span>}
        </p>
        {rec.reason && <p className="rec-reason">{rec.reason}</p>}
        {!rec.verified && (
          <p className="rec-search">
            Couldn’t confirm this album. <Link to={`/add?q=${encodeURIComponent(`${album.artist} ${album.title}`)}`}>Search for it</Link>
          </p>
        )}
      </div>
      <div className="icon-actions" role="group" aria-label={`${album.title}: actions`}>
        {ACTIONS.map(a => (
          <button
            key={a.action}
            type="button"
            className="icon-button"
            aria-label={a.label}
            data-label={a.label}
            disabled={busy}
            onClick={() => onAction(rec, a)}
          >
            <Icon name={a.action} />
          </button>
        ))}
      </div>
    </li>
  )
}

// The Recommendations tab. Fetched when the tab first opens: shelf albums get
// recs on that first open (stored for good), other albums wait for the button.
function RecsPanel({ album }) {
  const [state, setState] = useState({ status: 'loading' })
  const [busyId, setBusyId] = useState(null)
  const [toast, setToast] = useState(null) // { rec, text }
  const timer = useRef(null)

  function load() {
    return apiFetch(`/albums/${album.id}/recs`)
      .then(data => setState(data.recs ? { status: 'done', ...data } : { status: 'empty' }))
      .catch(err => setState({ status: 'error', error: err.message }))
  }

  useEffect(() => {
    load()
    return () => clearTimeout(timer.current)
    // Runs once per album: the panel is keyed by album id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function refresh() {
    setState(s => ({ ...s, status: s.recs ? 'refreshing' : 'loading' }))
    apiFetch(`/albums/${album.id}/recs/refresh`, { method: 'POST' })
      .then(data => setState({ status: 'done', ...data }))
      .catch(err => setState(s => ({ ...s, status: s.recs ? 'done' : 'error', error: err.message })))
  }

  function showToast(next) {
    clearTimeout(timer.current)
    setToast(next)
    timer.current = setTimeout(() => setToast(null), 8000)
  }

  function handleAction(rec, { action, done }) {
    setBusyId(rec.id)
    apiFetch(`/recs/${rec.id}/feedback`, { method: 'POST', body: { action } })
      .then(() => load())
      .then(() => showToast({ rec, text: `${done}: ${rec.album.title}` }))
      .catch(err => setState(s => ({ ...s, error: err.message })))
      .finally(() => setBusyId(null))
  }

  function handleUndo() {
    const { rec } = toast
    setToast(null)
    apiFetch(`/recs/${rec.id}/feedback`, { method: 'POST', body: { action: 'undo' } })
      .then(() => load())
      .catch(err => setState(s => ({ ...s, error: err.message })))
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
          {recs.map(rec => <RecCard key={rec.id} rec={rec} busy={busyId !== null} onAction={handleAction} />)}
        </ul>
      )}
      {state.error && <p className="status status--error" role="alert">{state.error}</p>}
      <p className="context-meta">
        {state.status === 'refreshing' ? 'Finding new recommendations…' : <>Found {formatAgo(state.generatedAt)}</>}
        {state.status !== 'refreshing' && (
          <> · <button type="button" className="link-button" onClick={refresh}>Refresh recs</button></>
        )}
      </p>
      <div className="toast-region" aria-live="polite">
        {toast && (
          <div className="toast">
            <span>{toast.text}</span>
            <button type="button" className="link-button" onClick={handleUndo}>Undo</button>
          </div>
        )}
      </div>
    </div>
  )
}

export default RecsPanel
