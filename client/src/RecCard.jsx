import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import AddChoice from './AddChoice'
import Cover from './Cover'
import RateDialog from './RateDialog'
import ThumbIcon from './ThumbIcon'
import { Facts, StatusPill } from './badges'
import { inkStamp } from './inkStamp'
import { findAlbumPath } from './shelf'
import { SpotifyLink } from './icons'

// "sampled" (plays but not one full listen, a status) or "≈3 full listens" (a fact).
function listenNote(rec) {
  if (!rec.plays) return null
  if (!rec.fullListens) return 'sampled'
  return `≈${rec.fullListens} full ${rec.fullListens === 1 ? 'listen' : 'listens'}`
}

const SHELF_TEXT = { queued: 'In your Queue', collected: 'In your Collection' }

// One rec (R6f): [Add] (Queue or Collect) · [Rate recommendation] · ×.
// The card stays after Add or a rating until × clears it.
// Head (title, facts) sits beside the cover; the body goes under both on the
// album page and phones, and stays beside the cover in the inbox's wide rows.
// feedback: what useRecFeedback returns.
export function RecCard({ rec, busy, feedback }) {
  const { album } = rec
  const [adding, setAdding] = useState(false)
  const [rating, setRating] = useState(false)
  const note = listenNote(rec)
  const added = rec.feedback === 'saved'
  const actions = useRef(null)
  const wasAdded = useRef(added)
  useEffect(() => {
    if (added && !wasAdded.current) inkStamp(actions.current, rec.shelf === 'queued' ? 'Queued' : 'Added')
    wasAdded.current = added
  }, [added, rec.shelf])
  // An unconfirmed pick opens the find page, to choose the right release.
  const title = (rec.verified || added) && album.id
    ? <Link to={`/album/${album.id}`}>{album.title}</Link>
    : <Link to={findAlbumPath(album.artist, album.title)}>{album.title}</Link>
  return (
    <li className={`rec${rec.verified ? '' : ' rec--unverified'}`}>
      <Cover src={album.coverUrl} size="rec" />
      <div className="rec-head">
        <p className="result-title">{title}</p>
        <p className="result-artist">{album.artist}</p>
        <p className="result-meta badge-line">
          <Facts label="About this pick" items={[
            album.year,
            rec.source === 'lastfm' ? 'Last.fm similar artists' : 'Claude',
            note !== 'sampled' && note,
          ]} />
          {note === 'sampled' && <StatusPill status="sampled" small title="You've played some of it, not a full listen" />}
          {!rec.verified && <StatusPill status="unverified" small />}
        </p>
      </div>
      <div className="rec-body">
        {rec.reason && <p className="rec-reason">{rec.reason}</p>}
        {!rec.verified && !added && (
          <p className="rec-search">
            Couldn’t confirm this album.
            <Link className="k-tool k-tool--sm" to={`/add?q=${encodeURIComponent(`${album.artist} ${album.title}`)}`}>Search for it</Link>
          </p>
        )}
        {rec.verdict && (
          <button type="button" className={`rec-verdict rec-verdict--${rec.verdict}`} onClick={() => setRating(true)}
            aria-label={`Your rating: ${rec.verdict === 'up' ? 'liked' : 'not for you'}. Edit`}>
            <ThumbIcon down={rec.verdict === 'down'} size={16} />
            <span className="rec-verdict-text">
              {rec.verdictNote || (rec.verdict === 'up' ? 'You liked this pick' : 'Not for you')}
            </span>
          </button>
        )}
        <div className="action-row rec-actions" ref={actions} role="group" aria-label={`${album.title}: actions`}>
          {added ? (
            <Link className="rec-added" to={`/album/${album.id}`}>✓ {SHELF_TEXT[rec.shelf] ?? 'Added'}</Link>
          ) : (
            <button type="button" className="action-button action-button--default" aria-expanded={adding}
              disabled={busy} onClick={() => setAdding(a => !a)}>
              Add
            </button>
          )}
          <button type="button" className="action-button rec-rate" disabled={busy} onClick={() => setRating(true)}>
            <ThumbIcon size={15} />
            {rec.verdict ? 'Edit rating' : <span>Rate<span className="rec-rate-word"> recommendation</span></span>}
          </button>
          <SpotifyLink url={album.spotifyUrl} label={`${album.title} by ${album.artist}`} className="rec-spotify" />
        </div>
        {adding && !added && (
          <AddChoice
            label={album.title}
            busy={busy}
            onQueue={() => { setAdding(false); feedback.queue(rec) }}
            onCollect={(fields, tags) => feedback.collect(rec, fields, tags).then(() => setAdding(false))}
            onCancel={() => setAdding(false)}
          />
        )}
      </div>
      <button type="button" className="icon-button rec-clear" aria-label={`Clear ${album.title} from this list`}
        data-label="Clear from this list" disabled={busy} onClick={() => feedback.dismiss(rec)}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8"
          strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
      {rating && (
        <RateDialog rec={rec} onSave={r => feedback.rate(rec, r)} onClose={() => setRating(false)} />
      )}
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
          <button type="button" className="toast-btn" onClick={onUndo}>Undo</button>
        </div>
      )}
    </div>
  )
}
