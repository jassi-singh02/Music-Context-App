import { useEffect, useId, useRef, useState } from 'react'
import ThumbIcon from './ThumbIcon'
import Icon, { CloseButton } from './icons'

const MAX_NOTE = 500

// Rate recommendation (R6f): thumbs up or down on the pick itself (not the
// album), with an optional note. Stored for the rec-engine phase; nothing
// reaches Claude yet. onSave({ verdict, note } | null) returns a promise.
function RateDialog({ rec, onSave, onClose }) {
  const dialog = useRef(null)
  const id = useId()
  const [verdict, setVerdict] = useState(rec.verdict)
  const [note, setNote] = useState(rec.verdictNote ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const el = dialog.current
    el.showModal()
    return () => { if (el.open) el.close() }
  }, [])

  function save(rating) {
    setSaving(true)
    setError('')
    onSave(rating)
      .then(() => dialog.current?.close())
      .catch(err => {
        setError(err.message)
        setSaving(false)
      })
  }

  function handleSubmit(e) {
    e.preventDefault()
    if (verdict) save({ verdict, note: note.trim() || null })
  }

  const length = [...note].length
  return (
    <dialog ref={dialog} className="rate-dialog" aria-labelledby={`${id}-title`} onClose={onClose}
      onClick={e => { if (e.target === dialog.current) dialog.current.close() }}>
      <form onSubmit={handleSubmit}>
        <CloseButton onClick={() => dialog.current.close()} className="dialog-x--corner" />
        <p className="eyebrow">Rate recommendation</p>
        <h3 className="rate-dialog-title" id={`${id}-title`}>
          {rec.album.title} <span className="rate-dialog-artist">{rec.album.artist}</span>
        </h3>
        <p className="rate-dialog-help">Was this a good pick for you? This rates the recommendation, not the album.</p>
        <div className="rate-thumbs" role="group" aria-label="Your verdict">
          <button type="button" className="rate-thumb" aria-pressed={verdict === 'up'} onClick={() => setVerdict('up')}>
            <ThumbIcon size={22} /> I like this recommendation
          </button>
          <button type="button" className="rate-thumb rate-thumb--down" aria-pressed={verdict === 'down'} onClick={() => setVerdict('down')}>
            <ThumbIcon down size={22} /> Not for me
          </button>
        </div>
        <label className="rate-note-label" htmlFor={`${id}-note`}>What did you think? <span className="add-choice-hint">optional</span></label>
        <textarea
          id={`${id}-note`}
          className="text-input rate-note"
          rows={4}
          value={note}
          maxLength={MAX_NOTE}
          onChange={e => setNote(e.target.value)}
          placeholder="Too polished next to the seed album, but the second half lands."
        />
        <p className={`rate-count${length > MAX_NOTE - 50 ? ' rate-count--near' : ''}`} aria-live="polite">{length} / {MAX_NOTE}</p>
        {error && <p className="status status--error" role="alert">{error}</p>}
        <div className="rate-dialog-actions">
          <button type="submit" className="button button--primary" disabled={!verdict || saving}>Save</button>
          <button type="button" className="button" onClick={() => dialog.current.close()} disabled={saving}>Cancel</button>
          {rec.verdict && (
            <button type="button" className="k-tool k-tool--quiet rate-clear" onClick={() => save(null)} disabled={saving}>
              <Icon name="close" size={14} />Clear rating
            </button>
          )}
        </div>
      </form>
    </dialog>
  )
}

export default RateDialog
