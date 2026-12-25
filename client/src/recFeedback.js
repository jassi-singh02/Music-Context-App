import { useEffect, useRef, useState } from 'react'
import { apiFetch } from './api'
import { isEmptyLog } from './shelf'

// Feedback on rec cards (R6f: Add · Rate · ×) with an Undo toast for Add and
// ×. reload() refetches the list after each action: an added card stays with
// its new status; a cleared one gives its place to the next stored rec.
export function useRecFeedback(reload, onError) {
  const [busyId, setBusyId] = useState(null)
  const [toast, setToast] = useState(null) // { rec, text }
  const timer = useRef(null)

  useEffect(() => () => clearTimeout(timer.current), [])

  function act(rec, action, done, extra = {}) {
    setBusyId(rec.id)
    return apiFetch(`/recs/${rec.id}/feedback`, { method: 'POST', body: { action, ...extra } })
      .then(() => reload())
      .then(() => {
        clearTimeout(timer.current)
        setToast({ rec, text: `${done}: ${rec.album.title}` })
        timer.current = setTimeout(() => setToast(null), 8000)
      })
      .finally(() => setBusyId(null))
  }

  const reported = promise => promise.catch(err => onError(err.message))

  function undo() {
    const { rec } = toast
    setToast(null)
    reported(apiFetch(`/recs/${rec.id}/feedback`, { method: 'POST', body: { action: 'undo' } }).then(() => reload()))
  }

  return {
    busyId,
    toast,
    undo,
    queue: rec => reported(act(rec, 'save', 'Added to your Queue')),
    // Returns the promise: the Collect form shows its own error.
    collect: (rec, fields, tags) =>
      act(rec, 'collect', 'Added to your Collection', { log: isEmptyLog(fields) ? null : fields, tags }),
    dismiss: rec => reported(act(rec, 'dismiss', 'Cleared')),
    // rating: { verdict, note } or null to clear. Returns the promise (the dialog shows errors).
    rate: (rec, rating) =>
      apiFetch(`/recs/${rec.id}/rating`, rating ? { method: 'PUT', body: rating } : { method: 'DELETE' })
        .then(() => reload()),
  }
}

export const INBOX_CHANGED = 'inbox-changed'

// Lets the nav badge update as soon as the inbox is opened or acted on.
export function announceInbox() {
  window.dispatchEvent(new Event(INBOX_CHANGED))
}
