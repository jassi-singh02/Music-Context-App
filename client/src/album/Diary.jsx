import { useState } from 'react'
import LogForm from '../LogForm'
import Icon from '../icons'
import { apiFetch } from '../api'
import { formatRating } from '../shelf'
import Expandable from '../Expandable'

// Your log entries as diary cards: a calendar-page date, the note (or an
// invitation to add one), the rating as a stamp, and Edit / Delete as icon
// buttons. Dated entries newest first, then undated ones ("heard before")
// on dashed cards. onChange() after an edit or delete.
function Diary({ log, onChange }) {
  const [error, setError] = useState('')
  if (log.length === 0) return <p className="status">No listens logged yet.</p>
  const dated = log.filter(item => item.listenedOn)
  const undated = log.filter(item => !item.listenedOn)
  return (
    <>
      {error && <p className="status status--error" role="alert">{error}</p>}
      <ol className="diary" aria-label="Your log">
        {[...dated, ...undated].map(item => (
          <li key={item.id} className={`diary-entry${item.listenedOn ? '' : ' diary-entry--before'}`}>
            <DateBlock iso={item.listenedOn} />
            <DiaryLine item={item} onChange={onChange} onError={setError} />
          </li>
        ))}
      </ol>
    </>
  )
}

function dateParts(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  return { date, mo: date.toLocaleDateString(undefined, { month: 'short' }), d, y }
}

function dateLabel(iso) {
  return iso ? dateParts(iso).date.toLocaleDateString(undefined, { dateStyle: 'long' }) : 'Heard before (no date)'
}

// The calendar page: month, day, year; "Before · no date" for undated entries.
// written: iso is the day an undated entry was written, on a dashed page.
export function DateBlock({ iso, written = false }) {
  const parts = iso ? dateParts(iso) : null
  return (
    <span className={`date-block${written ? ' date-block--written' : ''}`} aria-hidden="true">
      <span className="date-mo">{parts ? parts.mo : 'Before'}</span>
      <span className="date-d">{parts ? parts.d : '·'}</span>
      <span className="date-y">{parts ? parts.y : 'no date'}</span>
    </span>
  )
}

// One log entry's note, rating stamp and Edit / Delete, editable in place.
function DiaryLine({ item, onChange, onError }) {
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const label = dateLabel(item.listenedOn)

  if (editing) {
    return (
      <div className="diary-line diary-line--editing">
        <LogForm
          initial={item}
          submitLabel="Save changes"
          onCancel={() => setEditing(false)}
          onSubmit={fields => apiFetch(`/log/${item.id}`, { method: 'PATCH', body: fields }).then(() => { setEditing(false); onChange() })}
        />
      </div>
    )
  }

  function remove() {
    setBusy(true)
    apiFetch(`/log/${item.id}`, { method: 'DELETE' })
      .then(() => { setConfirming(false); onChange() })
      .catch(err => onError(err.message))
      .finally(() => setBusy(false))
  }

  return (
    <div className="diary-line">
      <div className="diary-what">
        <span className="visually-hidden">{label}. </span>
        {item.note ? <Expandable text={item.note} id={`diary-note-${item.id}`} paraClass="diary-note" wholeIfShort /> : (
          <p className="diary-note diary-note--empty">
            {item.listenedOn ? 'Listened' : 'Heard before you started logging'}
            {' · '}
            <button type="button" className="k-ghost" onClick={() => setEditing(true)}>Add your thoughts</button>
          </p>
        )}
        {confirming && (
          <div className="confirm" role="group" aria-label="Delete this entry?">
            <span>Delete this log entry? It can’t be undone.</span>
            <button type="button" className="btn btn--danger btn--sm" onClick={remove} disabled={busy}>Delete entry</button>
            <button type="button" className="btn btn--sm" onClick={() => setConfirming(false)}>Keep</button>
          </div>
        )}
      </div>
      <div className="diary-side">
        {item.rating != null && (
          <span className="stamp" aria-label={`Rated ${formatRating(item.rating)} out of 10`}>{formatRating(item.rating)}<small>/10</small></span>
        )}
        <span className="row-tools">
          <button type="button" className="k-icon" onClick={() => setEditing(true)} aria-label={`Edit the entry from ${label}`} title="Edit">
            <Icon name="edit" />
          </button>
          <button type="button" className="k-icon k-icon--danger" onClick={() => setConfirming(true)} aria-label={`Delete the entry from ${label}`} title="Delete">
            <Icon name="trash" />
          </button>
        </span>
      </div>
    </div>
  )
}

export default Diary
