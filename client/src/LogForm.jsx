import { useId, useState } from 'react'
import RatingInput from './RatingInput'
import { todayLocal } from './shelf'

// Add or edit one log entry: date, optional rating, optional note.
function LogForm({ initial, title, submitLabel = 'Save', onSubmit, onCancel }) {
  const id = useId()
  const [listenedOn, setListenedOn] = useState(initial?.listenedOn ?? todayLocal())
  const [rating, setRating] = useState(initial?.rating ?? null)
  const [note, setNote] = useState(initial?.note ?? '')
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
    onSubmit({ listenedOn, rating, note: note.trim() || null }).catch(err => {
      setError(err.message)
      setSaving(false)
    })
  }

  return (
    <form className="log-form" onSubmit={handleSubmit}>
      {title && <p className="log-form-title">{title}</p>}
      <div className="field-row">
        <label className="field">
          <span className="field-label">Date</span>
          <input
            type="date"
            className="text-input"
            value={listenedOn}
            max={todayLocal()}
            required
            onChange={e => setListenedOn(e.target.value)}
          />
        </label>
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
      {error && <p className="status status--error" role="alert">{error}</p>}
      <div className="form-actions">
        <button type="submit" className="button button--primary" disabled={saving}>
          {saving ? 'Saving…' : submitLabel}
        </button>
        <button type="button" className="link-button" onClick={onCancel} disabled={saving}>
          {initial ? 'Cancel' : 'Skip'}
        </button>
      </div>
    </form>
  )
}

export default LogForm
