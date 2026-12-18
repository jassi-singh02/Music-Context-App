import { useEffect, useRef, useState } from 'react'
import { apiFetch } from './api'

// Feedback on recs with an Undo toast. reload() refetches the list after each
// action, so the next stored rec takes the answered one's place.
export function useRecFeedback(reload, onError) {
  const [busyId, setBusyId] = useState(null)
  const [toast, setToast] = useState(null) // { rec, text }
  const timer = useRef(null)

  useEffect(() => () => clearTimeout(timer.current), [])

  function act(rec, { action, done }) {
    setBusyId(rec.id)
    apiFetch(`/recs/${rec.id}/feedback`, { method: 'POST', body: { action } })
      .then(() => reload())
      .then(() => {
        clearTimeout(timer.current)
        setToast({ rec, text: `${done}: ${rec.album.title}` })
        timer.current = setTimeout(() => setToast(null), 8000)
      })
      .catch(err => onError(err.message))
      .finally(() => setBusyId(null))
  }

  function undo() {
    const { rec } = toast
    setToast(null)
    apiFetch(`/recs/${rec.id}/feedback`, { method: 'POST', body: { action: 'undo' } })
      .then(() => reload())
      .catch(err => onError(err.message))
  }

  return { busyId, toast, act, undo }
}

export const INBOX_CHANGED = 'inbox-changed'

// Lets the nav badge update as soon as the inbox is opened or acted on.
export function announceInbox() {
  window.dispatchEvent(new Event(INBOX_CHANGED))
}
