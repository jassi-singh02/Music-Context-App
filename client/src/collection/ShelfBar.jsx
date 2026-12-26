import { useState } from 'react'
import { Link } from 'react-router'
import { NO_FILTERS, browseSearch, describeFilters, filtersKey, filtersOf, sortName } from './browse'
import { createShelf, updateShelf } from '../savedShelves'
import Icon from '../icons'

const MAX_SHELF_NAME = 60
const shelfQuery = s => browseSearch({ ...s.filters, sort: s.sort, sortChosen: true, saved: s.id })

// Saved shelves (R6e): "Save as shelf" (or "Pin as shelf" for one tag alone)
// whenever a filter is on; "Saved as …" when those rules are already a
// shelf; and, on a shelf opened from its row, "Update shelf" after changes.
// Search text, group and layout aren't saved; a built-in shelf's view can't
// be saved (its rule isn't a filter).
// onSaved(shelf) after a new shelf is saved (the page shows an Undo toast).
function ShelfBar({ state, savedShelves, tagNames, update, onReload, onSaved }) {
  const [name, setName] = useState(null) // the name being typed, or null
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const filters = filtersOf(state)
  const key = JSON.stringify(filters)
  const hasRules = key !== '{}'
  const current = state.saved ? savedShelves.find(s => s.id === state.saved) ?? null : null
  const duplicate = savedShelves.find(s => filtersKey(s.filters) === key && s.id !== current?.id)
  const onlyTag = Object.keys(filters).length === 1 && filters.tag?.length === 1

  if (state.shelf) return null

  function run(work) {
    setBusy(true)
    setError('')
    return work()
      .catch(err => { setError(err.message); if (err.status === 409) onReload() })
      .finally(() => setBusy(false))
  }

  function save(shelf) {
    return run(async () => {
      const { shelf: saved } = await createShelf(shelf)
      setName(null)
      await onReload()
      update({ saved: saved.id, sort: saved.sort, sortChosen: true })
      onSaved(saved)
    })
  }

  if (current) {
    const changed = filtersKey(current.filters) !== key || current.sort !== state.sort
    return (
      <div className="shelf-bar" role="group" aria-label="Saved shelf">
        <span className="shelf-bar-label">Shelf: <strong>{current.name}</strong></span>
        {changed && !hasRules && <span className="shelf-bar-note">A shelf needs at least one filter.</span>}
        {changed && hasRules && duplicate && (
          <span className="shelf-bar-note">Same rules as <Link to={`/${shelfQuery(duplicate)}`}>“{duplicate.name}”</Link></span>
        )}
        {changed && hasRules && !duplicate && (
          <button type="button" className="button button--primary" disabled={busy}
            onClick={() => run(async () => { await updateShelf(current.id, { filters, sort: state.sort }); await onReload() })}>
            Update shelf
          </button>
        )}
        {changed && (
          <button type="button" className="button" disabled={busy}
            onClick={() => update({ ...NO_FILTERS, ...current.filters, sort: current.sort, sortChosen: true })}>
            Undo changes
          </button>
        )}
        {error && <span className="status status--error" role="alert">{error}</span>}
      </div>
    )
  }

  if (!hasRules) return null
  if (duplicate) {
    return (
      <div className="shelf-bar">
        <span className="shelf-bar-note">Saved as <Link to={`/${shelfQuery(duplicate)}`}>“{duplicate.name}”</Link></span>
      </div>
    )
  }
  if (name !== null) {
    const sort = state.sortChosen ? state.sort : 'added'
    return (
      <form className="shelf-bar" onSubmit={e => { e.preventDefault(); save({ name, filters, sort }) }}>
        <label className="shelf-bar-name">
          <span>Shelf name</span>
          <input className="text-input" value={name} maxLength={MAX_SHELF_NAME} autoFocus required
            onChange={e => setName(e.target.value)} disabled={busy} />
        </label>
        <button type="submit" className="button button--primary" disabled={busy || !name.trim()}>Save shelf</button>
        <button type="button" className="button" onClick={() => setName(null)} disabled={busy}>Cancel</button>
        <span className="shelf-bar-note">
          Sorted by {sortName(sort).toLowerCase()}; it sits after Queue on the Shelves page.
        </span>
        {error && <span className="status status--error" role="alert">{error}</span>}
      </form>
    )
  }
  return (
    <div className="shelf-bar">
      {onlyTag ? (
        <button type="button" className="button" disabled={busy}
          onClick={() => save({ name: (tagNames.get(filters.tag[0]) || 'Tag').slice(0, MAX_SHELF_NAME), filters, sort: 'tagged' })}>
          <Icon name="pin" size={14} />Pin as shelf
        </button>
      ) : (
        <button type="button" className="button" disabled={busy}
          onClick={() => setName(describeFilters(filters, tagNames).slice(0, MAX_SHELF_NAME))}>
          <Icon name="save" size={14} />Save as shelf
        </button>
      )}
      {error && <span className="status status--error" role="alert">{error}</span>}
    </div>
  )
}

export default ShelfBar
