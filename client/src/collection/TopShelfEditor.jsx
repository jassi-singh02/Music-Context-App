import { useMemo, useState } from 'react'
import { DndContext, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core'
import {
  SortableContext, arrayMove, horizontalListSortingStrategy, sortableKeyboardCoordinates, useSortable,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import Cover from '../Cover'
import { apiFetch } from '../api'
import { searchIndex } from './browse'
import { TOP_SHELF_MAX } from './shelves'
import Icon from '../icons'

const RESULTS = 8

function PinnedItem({ album, index, onRemove }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: album.id })
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`pinned${isDragging ? ' pinned--dragging' : ''}`}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        className="pinned-handle"
        aria-label={`Move ${album.title}, position ${index + 1}. Press space, then the arrow keys.`}
        {...attributes}
        {...listeners}
      >
        <Cover src={album.coverUrl} size="tile" />
      </button>
      <span className="pinned-rank">{index + 1}</span>
      <span className="album-tile-title">{album.title}</span>
      <span className="album-tile-artist">{album.artist}</span>
      <button type="button" className="k-icon k-icon--sm k-icon--danger pinned-remove" onClick={() => onRemove(album.id)}
        aria-label={`Take ${album.title} off the Top shelf`} title="Take off the Top shelf">
        <Icon name="close" size={14} />
      </button>
    </li>
  )
}

// Edit mode for the Top shelf: drag to reorder (or space + arrow keys),
// remove, and add from a search of the collection. Saved as one ordered list.
function TopShelfEditor({ albums, pinned, onCancel, onSaved }) {
  const [ids, setIds] = useState(() => pinned.map(a => a.id))
  const [query, setQuery] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const byId = useMemo(() => new Map(albums.map(a => [a.id, a])), [albums])
  const index = useMemo(() => searchIndex(albums), [albums])
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const full = ids.length >= TOP_SHELF_MAX
  const results = query.trim()
    ? index.search(query.trim()).map(r => r.item.album).filter(a => !ids.includes(a.id)).slice(0, RESULTS)
    : []

  function onDragEnd({ active, over }) {
    if (!over || active.id === over.id) return
    setIds(list => arrayMove(list, list.indexOf(active.id), list.indexOf(over.id)))
  }

  function save() {
    setSaving(true)
    setError('')
    apiFetch('/collection/top-shelf', { method: 'PATCH', body: { albumIds: ids } })
      .then(onSaved)
      .catch(err => { setError(err.message); setSaving(false) })
  }

  return (
    <section className="shelf shelf--editing" aria-labelledby="shelf-top-edit">
      <div className="shelf-head">
        <div>
          <h3 className="shelf-title" id="shelf-top-edit">Top shelf <span className="shelf-count">· {ids.length} of {TOP_SHELF_MAX}</span></h3>
          <p className="shelf-subtitle">Drag covers to reorder. On a keyboard, focus a cover, press space, then use the arrow keys.</p>
        </div>
        <div className="shelf-head-actions">
          <button type="button" className="button" onClick={onCancel} disabled={saving}>Cancel</button>
          <button type="button" className="button button--primary" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
      {error && <p className="status status--error" role="alert">{error}</p>}

      {ids.length > 0 ? (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={ids} strategy={horizontalListSortingStrategy}>
            <ol className="shelf-row shelf-row--editing">
              {ids.map((id, i) => byId.get(id) && (
                <PinnedItem key={id} album={byId.get(id)} index={i} onRemove={rid => setIds(list => list.filter(x => x !== rid))} />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
      ) : (
        <p className="shelf-subtitle">Nothing picked yet. Search below to add albums.</p>
      )}

      <div className="top-add">
        <label className="field-label" htmlFor="top-add-search">Add albums</label>
        <input
          id="top-add-search"
          type="search"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder={full ? `The shelf holds ${TOP_SHELF_MAX}. Remove one to add another.` : 'Search your collection…'}
          disabled={full}
          maxLength={100}
          autoComplete="off"
        />
        {results.length > 0 && (
          <ul className="top-add-results">
            {results.map(a => (
              <li key={a.id}>
                <Cover src={a.coverUrl} size="mini" />
                <span className="album-line-main">
                  <span className="album-line-title"><span className="album-line-title-text">{a.title}</span></span>
                  <span className="album-line-artist">{a.artist}</span>
                </span>
                <button type="button" className="button" onClick={() => setIds(list => [...list, a.id])} disabled={full}>
                  Add<span className="visually-hidden"> {a.title}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

export default TopShelfEditor
