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
import { formatPlays } from './shelf'

function Tile({ entry, rank, sortable }) {
  // rank is null when the grid is sorted for viewing, not in your order.
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: entry.id,
    disabled: !sortable,
  })
  const style = { transform: CSS.Transform.toString(transform), transition }

  return (
    <li ref={setNodeRef} style={style} className={`fav-tile${isDragging ? ' fav-tile--dragging' : ''}`}>
      <Link to={`/album/${entry.album.id}`} className="fav-link">
        <Cover src={entry.album.coverUrl} size="tile" />
        {rank !== null && <span className="fav-rank">{rank}</span>}
        <span className="fav-title">{entry.album.title}</span>
        <span className="fav-artist">{entry.album.artist}</span>
        {entry.plays > 0 && <span className="fav-plays">{formatPlays(entry)}</span>}
      </Link>
      {sortable && (
        <button
          type="button"
          ref={setActivatorNodeRef}
          className="fav-handle"
          aria-label={`Move ${entry.album.title}, position ${rank ?? ''}`}
          {...attributes}
          {...listeners}
        >
          <span aria-hidden="true">⠿</span>
        </button>
      )}
    </li>
  )
}

// The collection in your order. Drag the handle (mouse), or focus it and use
// Space + arrow keys, to reorder. Reordering needs the whole collection on
// screen in your own order (not a view sort), since the server takes the full
// order at once.
function CollectionGrid({ entries: initial, total, reorderable = true, onStale }) {
  const [entries, setEntries] = useState(initial)
  const [error, setError] = useState('')
  const sortable = reorderable && entries.length === total && entries.length > 1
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
    apiFetch('/shelf/collection/order', { method: 'PUT', body: { ids: next.map(e => e.id) } }).catch(err => {
      setEntries(before)
      // 409: the collection changed elsewhere; reload the real order.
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
              <Tile key={entry.id} entry={entry} rank={reorderable ? i + 1 : null} sortable={sortable} />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      {sortable && <p className="fav-hint">Drag ⠿ to reorder, or focus it and use Space and the arrow keys.</p>}
      {!reorderable && entries.length > 1 && <p className="fav-hint">Sorted for viewing. Switch to “Your order” to rearrange.</p>}
    </>
  )
}

export default CollectionGrid
