import { useState } from 'react'
import { Link } from 'react-router'
import Cover from './Cover'
import ShelfActions from './ShelfActions'
import { TAG_LABELS, formatDate, formatPlays, formatRating, formatTimestamp, sourceLabel } from './shelf'

function EntryMeta({ entry, view }) {
  const source = [sourceLabel(entry.sourceType), entry.sourceDetail].filter(Boolean).join(' · ')
  const plays = formatPlays(entry)
  if (view === 'queue') {
    return (
      <>
        <span className={`badge badge--tag badge--${entry.tag}`}>{TAG_LABELS[entry.tag]}</span>
        {[source, entry.queuedAt && `Queued ${formatTimestamp(entry.queuedAt)}`, plays].filter(Boolean).join(' · ')}
      </>
    )
  }
  const when = entry.lastListenedOn
    ? `Listened ${formatDate(entry.lastListenedOn)}`
    : entry.logCount > 0 ? 'Heard before' : null
  return <>{[when, entry.logCount > 0 && `logged ${entry.logCount}×`, plays].filter(Boolean).join(' · ')}</>
}

// One saved album in a Queue or Listened list. Actions save right away and
// the parent reloads, since an action can move the album out of this list.
// If an action sends the album to the Archive, the row stays (with Undo)
// until the next reload.
function EntryRow({ entry, view, onChanged }) {
  const [held, setHeld] = useState(null)
  const shown = held ?? entry
  const { album } = shown

  function handleChange(updated, meta) {
    if (meta.autoArchived) setHeld(updated)
    else { setHeld(null); onChanged() }
  }

  return (
    <li className="result">
      <div className="result-row">
        <Cover src={album.coverUrl} />
        <div className="result-info">
          <p className="result-title"><Link to={`/album/${album.id}`}>{album.title}</Link></p>
          <p className="result-artist">{album.artist}</p>
          <p className="result-meta">
            <EntryMeta entry={shown} view={view} />
            {shown.currentRating !== null && <span className="badge badge--rating">{formatRating(shown.currentRating)}</span>}
            {shown.inCollection && <span className="badge badge--star" aria-label="In your collection">★</span>}
            {!album.verified && <span className="badge badge--unverified">unverified</span>}
          </p>
        </div>
        <ShelfActions entry={shown} label={album.title} onChange={handleChange} />
      </div>
    </li>
  )
}

export default EntryRow
