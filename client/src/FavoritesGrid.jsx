import { useState } from 'react'
import { Link } from 'react-router'
import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import Cover from './Cover'
import { apiFetch } from './api'

function Tile({ entry, rank, sortable }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: entry.id,
    disabled: !sortable,
  })
  const style = { transform: CSS.Transform.toString(transform), transition }

  return (
    <li ref={setNodeRef} style={style} className={`fav-tile${isDragging ? ' fav-tile--dragging' : ''}`}>
      <Link to={`/album/${entry.id}`} className="fav-link">
        <Cover src={entry.album.coverUrl} size="tile" />
        <span className="fav-rank">{rank}</span>
        <span className="fav-title">{entry.album.title}</span>
        <span className="fav-artist">{entry.album.artist}</span>
      </Link>
      {sortable && (
        <button
          type="button"
          ref={setActivatorNodeRef}
          className="fav-handle"
          aria-label={`Move ${entry.album.title}, position ${rank}`}
          {...attributes}
          {...listeners}
        >
          <span aria-hidden="true">⠿</span>
        </button>
      )}
    </li>
  )
}

// Favorites in their chosen order. Drag the handle (mouse), or focus it and use
// Space + arrow keys, to reorder. Reordering needs the whole list on screen,
// since the server takes the full order at once.
function FavoritesGrid({ entries: initial, total, onStale }) {
  const [entries, setEntries] = useState(initial)
  const [error, setError] = useState('')
  const sortable = entries.length === total && entries.length > 1
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const titleOf = id => entries.find(e => e.id === id)?.album.title ?? 'album'
  const positionOf = id => entries.findIndex(e => e.id === id) + 1
  const announcements = {
    onDragStart: ({ active }) => `Picked up ${titleOf(active.id)}.`,
    onDragOver: ({ active, over }) => over ? `${titleOf(active.id)} is over position ${positionOf(over.id)}.` : undefined,
    onDragEnd: ({ active, over }) => over ? `${titleOf(active.id)} dropped at position ${positionOf(over.id)}.` : `${titleOf(active.id)} dropped.`,
    onDragCancel: ({ active }) => `Moving ${titleOf(active.id)} cancelled.`,
  }

  function handleDragEnd({ active, over }) {
    if (!over || active.id === over.id) return
    const before = entries
    const next = arrayMove(entries, positionOf(active.id) - 1, positionOf(over.id) - 1)
    setEntries(next)
    setError('')
    apiFetch('/shelf/favorites/order', { method: 'PUT', body: { ids: next.map(e => e.id) } }).catch(err => {
      setEntries(before)
      // 409: favorites changed elsewhere; reload the real order.
      if (err.status === 409) onStale()
      else setError(err.message)
    })
  }

  return (
    <>
      {error && <p className="status status--error" role="alert">{error}</p>}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
        accessibility={{ announcements }}
      >
        <SortableContext items={entries.map(e => e.id)} strategy={rectSortingStrategy}>
          <ol className="fav-grid">
            {entries.map((entry, i) => (
              <Tile key={entry.id} entry={entry} rank={i + 1} sortable={sortable} />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      {sortable && <p className="fav-hint">Drag ⠿ to reorder, or focus it and use Space and the arrow keys.</p>}
    </>
  )
}

export default FavoritesGrid
