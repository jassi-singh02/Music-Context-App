import { useState } from 'react'
import { apiFetch } from './api'
import { SOURCE_TYPES, lastUsedSource, rememberSource } from './shelf'

// Shown right after a save: where did you find it? Skippable (stays "manual").
// Also used on the album page to edit the source.
function SourcePicker({ entry, onSaved, onSkip, skipLabel = 'Skip' }) {
  const editing = entry.sourceType !== 'manual'
  const start = editing ? { sourceType: entry.sourceType, sourceDetail: entry.sourceDetail ?? '' } : lastUsedSource()
  const [sourceType, setSourceType] = useState(start.sourceType)
  const [sourceDetail, setSourceDetail] = useState(start.sourceDetail)
  const [captureNote, setCaptureNote] = useState(entry.captureNote ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  function handleSubmit(e) {
    e.preventDefault()
    setSaving(true)
    setError('')
    const body = { sourceType, sourceDetail: sourceDetail.trim() || null, captureNote: captureNote.trim() || null }
    apiFetch(`/shelf/${entry.id}`, { method: 'PATCH', body })
      .then(result => {
        rememberSource({ sourceType, sourceDetail: sourceDetail.trim() })
        onSaved(result.entry)
      })
      .catch(err => {
        setError(err.message)
        setSaving(false)
      })
  }

  return (
    <form className="source-picker" onSubmit={handleSubmit}>
      <div className="field-row">
        <label className="field">
          <span className="field-label">Found via</span>
          <select className="text-input" value={sourceType} onChange={e => setSourceType(e.target.value)}>
            {SOURCE_TYPES.map(s => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </label>
        <label className="field field--grow">
          <span className="field-label">Who or where (optional)</span>
          <input
            className="text-input"
            maxLength={200}
            placeholder="Maya, Pitchfork BNM, NTS…"
            value={sourceDetail}
            onChange={e => setSourceDetail(e.target.value)}
          />
        </label>
      </div>
      <label className="field">
        <span className="field-label">Why you saved it (optional)</span>
        <input
          className="text-input"
          maxLength={2000}
          placeholder="Maya said track 3"
          value={captureNote}
          onChange={e => setCaptureNote(e.target.value)}
        />
      </label>
      {error && <p className="status status--error" role="alert">{error}</p>}
      <div className="form-actions">
        <button type="submit" className="button button--primary" disabled={saving}>
          {saving ? 'Saving…' : 'Save source'}
        </button>
        <button type="button" className="link-button" onClick={onSkip} disabled={saving}>
          {skipLabel}
        </button>
      </div>
    </form>
  )
}

export default SourcePicker
