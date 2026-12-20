import { useId, useState } from 'react'
import RatingInput from './RatingInput'
import { todayLocal } from './shelf'

// Add or edit one log entry: a date (or none: "heard before"), optional rating,
// optional note. `queued` shows a "keep in queue" choice, since logging takes
// an album out of the queue by default. `startUndated` starts with no date
// (Collect: you've usually heard it before).
function LogForm({ initial, title, submitLabel = 'Save', queued = false, startUndated = false, onSubmit, onCancel }) {
  const id = useId()
  const editing = Boolean(initial)
  const [undated, setUndated] = useState(editing ? initial.listenedOn === null : startUndated)
  const [listenedOn, setListenedOn] = useState(initial?.listenedOn ?? todayLocal())
  const [rating, setRating] = useState(initial?.rating ?? null)
  const [note, setNote] = useState(initial?.note ?? '')
  const [keepInQueue, setKeepInQueue] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  function handleSubmit(e) {
    e.preventDefault()
    if (rating === undefined) {
      setError('Fix the rating first.')
      return
    }
    setSaving(true)
    setError('')
    const fields = { listenedOn: undated ? null : listenedOn, rating, note: note.trim() || null }
    onSubmit(fields, { keepInQueue }).catch(err => {
      setError(err.message)
      setSaving(false)
    })
  }

  return (
    <form className="log-form" onSubmit={handleSubmit}>
      {title && <p className="log-form-title">{title}</p>}
      <div className="field-row">
        <div className="field">
          <label className="field-label" htmlFor={`${id}-date`}>Date</label>
          <input
            id={`${id}-date`}
            type="date"
            className="text-input"
            value={undated ? '' : listenedOn}
            max={todayLocal()}
            required={!undated}
            disabled={undated}
            onChange={e => setListenedOn(e.target.value)}
          />
          <label className="check">
            <input type="checkbox" checked={undated} onChange={e => setUndated(e.target.checked)} />
            No date (heard before)
          </label>
        </div>
        <div className="field field--grow">
          <label className="field-label" htmlFor={`${id}-rating`}>Rating</label>
          <RatingInput id={`${id}-rating`} value={rating} onChange={setRating} />
        </div>
      </div>
      <label className="field">
        <span className="field-label">Note</span>
        <textarea
          className="text-input"
          rows={3}
          maxLength={10000}
          placeholder="What stood out this time?"
          value={note}
          onChange={e => setNote(e.target.value)}
        />
      </label>
      {queued && !editing && (
        <label className="check">
          <input type="checkbox" checked={keepInQueue} onChange={e => setKeepInQueue(e.target.checked)} />
          Keep it in the queue
        </label>
      )}
      {error && <p className="status status--error" role="alert">{error}</p>}
      <div className="form-actions">
        <button type="submit" className="button button--primary" disabled={saving}>
          {saving ? 'Saving…' : submitLabel}
        </button>
        <button type="button" className="link-button" onClick={onCancel} disabled={saving}>Cancel</button>
      </div>
    </form>
  )
}

export default LogForm
