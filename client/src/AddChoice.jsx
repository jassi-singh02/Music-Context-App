import { useState } from 'react'
import LogForm from './LogForm'

// Add's next step (round 6): Queue, or Collect with its optional rating,
// note, date and tags. Shared by the shelf actions and rec cards.
// onQueue(); onCollect(fields, tags) returns a promise (the form shows its error).
function AddChoice({ label, busy = false, onQueue, onCollect, onCancel }) {
  const [collecting, setCollecting] = useState(false)

  if (collecting) {
    return (
      <LogForm
        title={label ? `Collect ${label}: rating, note, date and tags are optional` : 'Collect: rating, note, date and tags are optional'}
        submitLabel="Collect"
        startUndated
        withTags
        onCancel={onCancel}
        onSubmit={(fields, { tags }) => onCollect(fields, tags)}
      />
    )
  }

  return (
    <div className="add-choice" role="group" aria-label={label ? `Add ${label}` : 'Add'}>
      <button type="button" className="button" disabled={busy} onClick={onQueue}>
        Queue <span className="add-choice-hint">to listen to</span>
      </button>
      <button type="button" className="button" disabled={busy} onClick={() => setCollecting(true)}>
        Collect <span className="add-choice-hint">heard it, keep it</span>
      </button>
      <button type="button" className="link-button" onClick={onCancel} disabled={busy}>Cancel</button>
    </div>
  )
}

export default AddChoice
