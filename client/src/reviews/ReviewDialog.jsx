import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import Cover from '../Cover'
import LogForm from '../LogForm'
import Icon, { CloseButton } from '../icons'
import { apiFetch } from '../api'
import { NowRating, Stamp } from './ReviewRow'
import { entryDay, shownEntry } from './reviewFilters'

function longDay(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { dateStyle: 'long' })
}

// An album's review in full, over the Reviews page: the note scrolls inside,
// between the album and the buttons. Edit, Add a note and Delete work on the
// entry shown (the review, or the latest rating when there's no review yet).
//
// item: the album. order: the list's album ids, for the arrows (buttons and
// keys). onStep(albumId), onClose(), onChange(): reload, a promise.
function ReviewDialog({ item, order, onStep, onClose, onChange }) {
  const { album, albumId, review, latest } = item
  const entry = shownEntry(item)
  const id = useId()
  const dialog = useRef(null)
  const body = useRef(null)
  const dirty = useRef(false) // the form has been touched
  const focusNext = useRef(null) // where the focus goes once a new mode is drawn
  // What you're doing, and on which album: another one always starts at reading.
  const [doing, setDoing] = useState({ albumId, mode: 'read' })
  const mode = doing.albumId === albumId ? doing.mode : 'read'
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const at = order.indexOf(albumId)
  const previous = at > 0 ? order[at - 1] : undefined
  const next = at >= 0 ? order[at + 1] : undefined

  useLayoutEffect(() => {
    const el = dialog.current
    el.showModal()
    return () => { if (el.open) el.close() }
  }, [])

  // Each album starts at the top of its note, ready to scroll with the keys;
  // the arrow buttons keep the focus while they can still be used.
  useEffect(() => {
    body.current.scrollTop = 0
    const focused = document.activeElement
    if (!focused?.closest?.('.review-step') || focused.disabled) body.current.focus({ preventScroll: true })
  }, [albumId])

  function go(newMode, focus) {
    dirty.current = false
    setMessage('')
    focusNext.current = focus ?? '.review-dialog-body'
    setDoing({ albumId, mode: newMode })
  }

  useLayoutEffect(() => {
    const el = focusNext.current && dialog.current.querySelector(focusNext.current)
    focusNext.current = null
    if (!el) return
    el.focus()
    if (el.tagName === 'TEXTAREA') el.setSelectionRange(el.value.length, el.value.length)
  }, [doing])

  // True, with a word about it, while the form has changes to lose.
  function unsaved() {
    const holds = mode === 'edit' && dirty.current
    if (holds) setMessage('Save or cancel your changes first.')
    return holds
  }

  // The ×, Escape and a click outside.
  function leave() {
    if (!unsaved() && !busy) onClose()
  }

  function step(to) {
    if (to === undefined || mode !== 'read') return
    setMessage('')
    onStep(to)
  }

  function onKeyDown(e) {
    // Handled here because a browser closes a dialog on a second Escape,
    // whatever onCancel says.
    if (e.key === 'Escape') {
      e.preventDefault()
      leave()
      return
    }
    if (e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || e.target.closest('input, textarea')) return
    if (e.key === 'ArrowLeft') { e.preventDefault(); step(previous) }
    if (e.key === 'ArrowRight') { e.preventDefault(); step(next) }
  }

  function remove() {
    setBusy(true)
    apiFetch(`/log/${entry.id}`, { method: 'DELETE' })
      .then(() => { onClose(); onChange() })
      .catch(err => { setMessage(err.message); setBusy(false) })
  }

  return (
    <dialog ref={dialog} className="review-dialog" aria-labelledby={`${id}-title`} onKeyDown={onKeyDown}
      onCancel={e => { e.preventDefault(); leave() }}
      onClose={() => {
        // Closed by the browser itself (a phone's back gesture).
        if (!dialog.current || dialog.current.open) return
        if (unsaved()) dialog.current.showModal()
        else onClose()
      }}
      onClick={e => { if (e.target === dialog.current) leave() }}>
      <header className="review-dialog-head">
        <span className="review-plate"><Cover src={album.coverUrl} /></span>
        <div>
          <h3 className="review-dialog-title" id={`${id}-title`}><Link to={`/album/${albumId}`} onClick={e => { if (unsaved()) e.preventDefault() }}>{album.title}</Link></h3>
          <p className="review-dialog-artist">{album.artist}{album.year && ` · ${album.year}`}</p>
          <p className="review-dialog-date">
            {review ? 'Reviewed' : 'Rated'} {longDay(entryDay(entry))}{!entry.listenedOn && ' · no listen date'}
          </p>
        </div>
        <div className="review-dialog-rating">
          <Stamp entry={entry} />
          <NowRating review={review} latest={latest} />
        </div>
        <CloseButton onClick={leave} className="dialog-x--corner" />
      </header>

      <div className="review-dialog-body" ref={body} role="region" aria-label={mode === 'edit' ? 'Edit' : 'Note'} tabIndex={mode === 'read' && entry.note ? 0 : -1}>
        {mode === 'edit' ? (
          <div onInput={() => { dirty.current = true }}
            onClick={e => { if (e.target.closest('.rating-input button')) dirty.current = true }}>
            <LogForm
              initial={entry}
              needsRating
              submitLabel="Save changes"
              onCancel={() => go('read')}
              onSubmit={fields => apiFetch(`/log/${entry.id}`, { method: 'PATCH', body: fields }).then(onChange).then(() => go('read'))}
            />
          </div>
        ) : entry.note ? <p className="review-dialog-note">{entry.note}</p> : (
          <>
            <p className="review-dialog-empty">No note yet.</p>
            <button type="button" className="button button--primary" onClick={() => go('edit', 'textarea')}>Add a note</button>
          </>
        )}
      </div>

      {(mode !== 'edit' || message) && (
        <footer className="review-dialog-foot">
          {message && <p className="status status--error" role="alert">{message}</p>}
          {mode === 'read' && (
            <>
              <span className="review-step">
                <button type="button" className="k-icon" aria-label="Previous" title="Previous" disabled={previous === undefined} onClick={() => step(previous)}><Icon name="back" /></button>
                {at >= 0 && <span>{(at + 1).toLocaleString()} of {order.length.toLocaleString()}</span>}
                <button type="button" className="k-icon" aria-label="Next" title="Next" disabled={next === undefined} onClick={() => step(next)}><Icon name="arrow" /></button>
              </span>
              <button type="button" className="k-tool k-tool--sm" onClick={() => go('edit', entry.note ? 'textarea' : '[id$="-rating"]')}><Icon name="edit" size={13} />Edit</button>
              <button type="button" className="k-tool k-tool--sm" onClick={() => go('delete', '.confirm .btn:last-child')}><Icon name="trash" size={13} />Delete</button>
            </>
          )}
          {mode === 'delete' && (
            <div className="confirm" role="group" aria-label="Delete this log entry?">
              <span>Delete this log entry? It can’t be undone. Any other entries for this album stay.</span>
              <button type="button" className="btn btn--danger btn--sm" onClick={remove} disabled={busy}>Delete entry</button>
              <button type="button" className="btn btn--sm" onClick={() => go('read')} disabled={busy}>Keep</button>
            </div>
          )}
        </footer>
      )}
    </dialog>
  )
}

export default ReviewDialog
