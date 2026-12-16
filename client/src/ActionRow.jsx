// The same three actions on every album card: [+ Queue] [Log] [Add to collection].
// Queue and collection toggle; Log opens the log form. Unsaved albums highlight
// the screen's default action, if it has one.
function ActionRow({ entry, defaultAction = null, busy = false, onAction, label }) {
  const saved = Boolean(entry)
  const queued = saved && entry.queued
  const inCollection = saved && entry.inCollection
  const buttons = [
    { action: 'queue', text: queued ? 'Queued ✓' : '+ Queue', pressed: queued, toggle: true },
    { action: 'log', text: 'Log', toggle: false },
    { action: 'collection', text: inCollection ? 'In collection' : 'Add to collection', star: true, pressed: inCollection, toggle: true },
  ]

  return (
    <div className="action-row" role="group" aria-label={label ? `Shelf actions for ${label}` : 'Shelf actions'}>
      {buttons.map(b => {
        const isDefault = !saved && b.action === defaultAction
        const className = ['action-button', b.pressed && 'action-button--on', isDefault && 'action-button--default']
          .filter(Boolean)
          .join(' ')
        return (
          <button
            key={b.action}
            type="button"
            className={className}
            aria-pressed={b.toggle ? Boolean(b.pressed) : undefined}
            disabled={busy}
            onClick={() => onAction(b.action)}
          >
            {b.star && <span className="action-star" aria-hidden="true">★</span>}
            {b.text}
          </button>
        )
      })}
    </div>
  )
}

export default ActionRow
