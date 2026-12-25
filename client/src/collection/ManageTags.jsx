import { useRef, useState } from 'react'
import { checkTag, deleteTag, fetchTags, renameTag } from '../tags'
import { createShelf, deleteShelf } from '../savedShelves'
import Icon, { CloseButton } from '../icons'

const albumsText = n => `${n.toLocaleString()} ${n === 1 ? 'album' : 'albums'}`

// Manage tags (opened from the Tags filter): every tag A–Z with its album
// count; rename (onto another tag's name it merges, after saying how many
// albums that touches), delete (after saying how many albums lose it), and
// pin: a saved shelf whose only rule is the tag, newest tagged first.
// onChanged({ goneId, replacedBy }) after every change, so the Collection
// reloads and a picked filter follows a merged or deleted tag.
function ManageTags({ onChanged }) {
  const dialog = useRef(null)
  const [tags, setTags] = useState(null)
  const [editing, setEditing] = useState(null) // { id, draft }
  const [confirm, setConfirm] = useState(null) // { type: 'merge' | 'suggest' | 'delete', tag, ... }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function load() {
    return fetchTags({ refresh: true }).then(setTags).catch(err => setError(err.message))
  }

  function open() {
    setEditing(null)
    setConfirm(null)
    setError('')
    load()
    dialog.current.showModal()
  }

  function run(work) {
    setBusy(true)
    setError('')
    return work().catch(err => setError(err.message)).finally(() => setBusy(false))
  }

  async function finish(change = {}) {
    setEditing(null)
    setConfirm(null)
    await load()
    onChanged(change)
  }

  // Asks the server what merging would touch, then asks you.
  async function askMerge(tag, name) {
    try {
      await renameTag(tag.id, name)
      await finish()
    } catch (err) {
      if (err.status !== 409) throw err
      setConfirm({ type: 'merge', tag, name, target: err.data.conflict, albums: err.data.albums })
    }
  }

  function togglePin(tag) {
    run(async () => {
      if (tag.pinnedShelf) await deleteShelf(tag.pinnedShelf.id)
      else await createShelf({ name: tag.name, filters: { tag: [String(tag.id)] }, sort: 'tagged' })
      await finish()
    })
  }

  function saveRename(tag) {
    const name = editing.draft.replace(/\s+/g, ' ').trim()
    if (!name || name === tag.name) {
      setEditing(null)
      return
    }
    run(async () => {
      const check = await checkTag(name)
      if (check.existing && check.existing.id !== tag.id) return askMerge(tag, check.existing.name)
      if (check.suggestion && check.suggestion.id !== tag.id) {
        setConfirm({ type: 'suggest', tag, name: check.name, suggestion: check.suggestion })
        return
      }
      await renameTag(tag.id, check.name)
      await finish()
    })
  }

  function renderConfirm() {
    const { type, tag } = confirm
    if (type === 'merge') {
      return (
        <div className="manage-tags-confirm" role="alert">
          <p>
            “{confirm.target.name}” already exists. Renaming merges “{tag.name}” into it: {albumsText(confirm.albums)} tagged
            “{tag.name}” will be tagged “{confirm.target.name}”.
          </p>
          <div className="form-actions">
            <button type="button" className="button button--primary" disabled={busy}
              onClick={() => run(async () => {
                await renameTag(tag.id, confirm.name, { merge: true })
                await finish({ goneId: tag.id, replacedBy: confirm.target.id })
              })}>
              Merge them
            </button>
            <button type="button" className="button" onClick={() => setConfirm(null)} disabled={busy}>Cancel</button>
          </div>
        </div>
      )
    }
    if (type === 'suggest') {
      return (
        <div className="manage-tags-confirm" role="alert">
          <p>Did you mean <strong>{confirm.suggestion.name}</strong>?</p>
          <div className="form-actions">
            <button type="button" className="button" disabled={busy}
              onClick={() => run(() => askMerge(tag, confirm.suggestion.name))}>
              Merge into “{confirm.suggestion.name}”
            </button>
            <button type="button" className="button" disabled={busy}
              onClick={() => run(async () => { await renameTag(tag.id, confirm.name); await finish() })}>
              Rename to “{confirm.name}”
            </button>
            <button type="button" className="button" onClick={() => setConfirm(null)} disabled={busy}>Cancel</button>
          </div>
        </div>
      )
    }
    return (
      <div className="manage-tags-confirm" role="alert">
        <p>
          Delete “{tag.name}”? It comes off {albumsText(tag.count)}
          {tag.pinnedShelf ? `, and its shelf “${tag.pinnedShelf.name}” goes too` : ''}. This can’t be undone.
        </p>
        <div className="form-actions">
          <button type="button" className="button button--danger" disabled={busy}
            onClick={() => run(async () => { await deleteTag(tag.id); await finish({ goneId: tag.id }) })}>
            Delete tag
          </button>
          <button type="button" className="button" onClick={() => setConfirm(null)} disabled={busy}>Keep</button>
        </div>
      </div>
    )
  }

  return (
    <>
      <button type="button" className="k-tool k-tool--sm facet-more" onClick={open}><Icon name="gear" size={14} />Manage tags</button>
      <dialog ref={dialog} className="manage-tags" aria-labelledby="manage-tags-title"
        onClick={e => { if (e.target === dialog.current) dialog.current.close() }}>
        <div className="manage-tags-head">
          <h3 className="shelf-title" id="manage-tags-title">Manage tags</h3>
          <CloseButton onClick={() => dialog.current.close()} />
        </div>
        {error && <p className="status status--error" role="alert">{error}</p>}
        {!tags && !error && <p className="status">Loading…</p>}
        {tags && tags.length === 0 && <p className="status">No tags yet. Add them on an album page.</p>}
        {tags && tags.length > 0 && (
          <ul className="manage-tags-list">
            {tags.map(tag => (
              <li key={tag.id} className="manage-tags-row">
                {editing?.id === tag.id ? (
                  <form className="manage-tags-edit" onSubmit={e => { e.preventDefault(); saveRename(tag) }}>
                    <label className="visually-hidden" htmlFor={`rename-${tag.id}`}>New name for {tag.name}</label>
                    <input id={`rename-${tag.id}`} className="text-input" value={editing.draft} maxLength={40} autoFocus
                      onChange={e => setEditing({ id: tag.id, draft: e.target.value })} disabled={busy || Boolean(confirm)} />
                    <button type="submit" className="button button--primary" disabled={busy || Boolean(confirm)}>Save</button>
                    <button type="button" className="button" onClick={() => { setEditing(null); setConfirm(null) }} disabled={busy}>
                      Cancel
                    </button>
                  </form>
                ) : (
                  <>
                    <span className="manage-tags-name">{tag.name}</span>
                    <span className="facet-count">{albumsText(tag.count)}</span>
                    <span className="row-tools">
                      <button type="button" className={`k-tool k-tool--sm pin-toggle${tag.pinnedShelf ? ' pin-toggle--on' : ''}`}
                        aria-pressed={Boolean(tag.pinnedShelf)} disabled={busy || Boolean(confirm)} onClick={() => togglePin(tag)}
                        title={tag.pinnedShelf ? 'Shown as a shelf. Press to unpin.' : 'Show this tag as a shelf'}>
                        <Icon name="pin" size={13} />{tag.pinnedShelf ? 'Pinned' : 'Pin'}
                      </button>
                      <button type="button" className="k-icon" disabled={busy || Boolean(confirm)}
                        onClick={() => { setConfirm(null); setEditing({ id: tag.id, draft: tag.name }) }}
                        aria-label={`Rename ${tag.name}`} title="Rename"><Icon name="edit" /></button>
                      <button type="button" className="k-icon k-icon--danger" disabled={busy || Boolean(confirm)}
                        onClick={() => { setEditing(null); setConfirm({ type: 'delete', tag }) }}
                        aria-label={`Delete ${tag.name}`} title="Delete"><Icon name="trash" /></button>
                    </span>
                  </>
                )}
                {confirm?.tag.id === tag.id && renderConfirm()}
              </li>
            ))}
          </ul>
        )}
      </dialog>
    </>
  )
}

export default ManageTags
