import { Link } from 'react-router'
import Cover from './Cover'

const ICONS = {
  save: <path d="M12 5v14M5 12h14" />,
  collect: <><rect x="4" y="4" width="16" height="16" rx="2" /><circle cx="12" cy="12" r="3.2" /></>,
  later: <><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></>,
  heard: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  dismiss: <path d="M6 6l12 12M18 6L6 18" />,
  not_my_taste: <path d="M7 4v10M7 14l3.5 6c1.4 0 2.5-1.1 2.5-2.5V15h4.6a2 2 0 0 0 2-2.3l-1.1-6.5A2 2 0 0 0 16.5 4H7M4 4h3v10H4z" />,
}

const ACTIONS = [
  { action: 'save', label: 'Add to Queue', done: 'Added to your Queue' },
  { action: 'collect', label: 'Collect (heard it, keep it)', done: 'Added to your Collection' },
  { action: 'later', label: 'Later (back in 30 days)', done: 'Snoozed for 30 days' },
  { action: 'heard', label: 'Already heard it', done: 'Marked as heard' },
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

export function RecCard({ rec, busy, onAction }) {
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

// toast: { text, link? } where link is an extra action before Undo
// (a react-router <Link> or any node).
export function UndoToast({ toast, onUndo }) {
  return (
    <div className="toast-region" aria-live="polite">
      {toast && (
        <div className="toast">
          <span>{toast.text}</span>
          {toast.link}
          <button type="button" className="link-button" onClick={onUndo}>Undo</button>
        </div>
      )}
    </div>
  )
}
