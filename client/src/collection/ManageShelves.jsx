import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { browseSearch, describeFilters } from './browse'
import { deleteShelf, reorderShelves, updateShelf } from '../savedShelves'
import Icon, { CloseButton } from '../icons'

// Manage shelves (on the Shelves page): your saved shelves in order, with
// rename, up/down, delete, how it's drawn (face-out ledge or spines) and a
// link to edit the rules in Browse all.
// Built-in shelves aren't here: their order is fixed.
function ManageShelves({ shelves, tagNames, onChanged }) {
  const dialog = useRef(null)
  const [editing, setEditing] = useState(null) // { id, draft }
  const [confirmId, setConfirmId] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function open() {
    setEditing(null)
    setConfirmId(null)
    setError('')
    dialog.current.showModal()
  }

  function run(work) {
    setBusy(true)
    setError('')
    return work()
      .then(() => onChanged())
      .catch(err => setError(err.message))
      .finally(() => setBusy(false))
  }

  function move(index, step) {
    const ids = shelves.map(s => s.id)
    const [id] = ids.splice(index, 1)
    ids.splice(index + step, 0, id)
    run(() => reorderShelves(ids))
  }

  function saveName(shelf) {
    const name = editing.draft.replace(/\s+/g, ' ').trim()
    if (!name || name === shelf.name) { setEditing(null); return }
    run(() => updateShelf(shelf.id, { name }).then(() => setEditing(null)))
  }

  return (
    <>
      <button type="button" className="k-tool" onClick={open}><Icon name="gear" size={14} />Manage your shelves</button>
      <dialog ref={dialog} className="manage-tags" aria-labelledby="manage-shelves-title"
        onClick={e => { if (e.target === dialog.current) dialog.current.close() }}>
        <div className="manage-tags-head">
          <h3 className="shelf-title" id="manage-shelves-title">Your shelves</h3>
          <CloseButton onClick={() => dialog.current.close()} />
        </div>
        <p className="shelf-subtitle manage-shelves-intro">
          They sit after Queue, in this order. Empty ones are hidden on the Shelves page but stay saved.
          Each stands face-out on a ledge (8 covers) unless you file it as spines (up to 20).
        </p>
        {error && <p className="status status--error" role="alert">{error}</p>}
        <ol className="manage-tags-list">
          {shelves.map((shelf, i) => (
            <li key={shelf.id} className="manage-tags-row">
              {editing?.id === shelf.id ? (
                <form className="manage-tags-edit" onSubmit={e => { e.preventDefault(); saveName(shelf) }}>
                  <label className="visually-hidden" htmlFor={`shelf-name-${shelf.id}`}>New name for {shelf.name}</label>
                  <input id={`shelf-name-${shelf.id}`} className="text-input" value={editing.draft} maxLength={60} autoFocus
                    onChange={e => setEditing({ id: shelf.id, draft: e.target.value })} disabled={busy} />
                  <button type="submit" className="button button--primary" disabled={busy}>Save</button>
                  <button type="button" className="button" onClick={() => setEditing(null)} disabled={busy}>Cancel</button>
                </form>
              ) : (
                <>
                  <span className="manage-tags-name">
                    {shelf.name}
                    <span className="manage-shelves-rules">{describeFilters(shelf.filters, tagNames)}</span>
                  </span>
                  <label className="manage-shelves-style">
                    <span className="visually-hidden">How {shelf.name} is shown</span>
                    <select value={shelf.style ?? 'ledge'} disabled={busy}
                      onChange={e => run(() => updateShelf(shelf.id, { style: e.target.value }))}>
                      <option value="ledge">Face-out</option>
                      <option value="spines">Spines</option>
                    </select>
                  </label>
                  <span className="row-tools">
                    <button type="button" className="k-icon" onClick={() => move(i, -1)} disabled={busy || i === 0}
                      aria-label={`Move ${shelf.name} up`} title="Move up"><Icon name="up" /></button>
                    <button type="button" className="k-icon" onClick={() => move(i, 1)} disabled={busy || i === shelves.length - 1}
                      aria-label={`Move ${shelf.name} down`} title="Move down"><Icon name="down" /></button>
                    <Link className="k-icon" onClick={() => dialog.current.close()}
                      to={`/${browseSearch({ ...shelf.filters, sort: shelf.sort, sortChosen: true, saved: shelf.id })}`}
                      aria-label={`Edit the rules for ${shelf.name}`} title="Edit rules"><Icon name="filter" /></Link>
                    <button type="button" className="k-icon" disabled={busy}
                      onClick={() => { setConfirmId(null); setEditing({ id: shelf.id, draft: shelf.name }) }}
                      aria-label={`Rename ${shelf.name}`} title="Rename"><Icon name="edit" /></button>
                    <button type="button" className="k-icon k-icon--danger" disabled={busy}
                      onClick={() => { setEditing(null); setConfirmId(shelf.id) }}
                      aria-label={`Delete ${shelf.name}`} title="Delete"><Icon name="trash" /></button>
                  </span>
                </>
              )}
              {confirmId === shelf.id && (
                <div className="manage-tags-confirm" role="alert">
                  <p>Delete the shelf “{shelf.name}”? Its albums and tags stay; only the row goes.</p>
                  <div className="form-actions">
                    <button type="button" className="button button--danger" disabled={busy}
                      onClick={() => run(() => deleteShelf(shelf.id).then(() => setConfirmId(null)))}>
                      Delete shelf
                    </button>
                    <button type="button" className="button" onClick={() => setConfirmId(null)} disabled={busy}>Keep</button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ol>
      </dialog>
    </>
  )
}

export default ManageShelves
