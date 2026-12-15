// The same four actions on every album card: [To Listen] [Done] [★ Favorite] [Deep dive].
// Unsaved albums highlight the screen's default action; saved ones show their state.
function ActionRow({ entry, defaultStatus = 'to_listen', busy = false, onAction, label }) {
  const saved = Boolean(entry)
  const buttons = [
    { action: 'to_listen', text: 'To Listen', pressed: saved && entry.status === 'to_listen' },
    { action: 'done', text: 'Done', pressed: saved && entry.status === 'done' },
    { action: 'favorite', text: 'Favorite', star: true, pressed: saved && entry.favorite },
    { action: 'deep_dive', text: 'Deep dive', pressed: saved && entry.deepDive },
  ]

  return (
    <div className="action-row" role="group" aria-label={label ? `Shelf actions for ${label}` : 'Shelf actions'}>
      {buttons.map(b => {
        const isDefault = !saved && b.action === defaultStatus
        const className = ['action-button', b.pressed && 'action-button--on', isDefault && 'action-button--default']
          .filter(Boolean)
          .join(' ')
        return (
          <button
            key={b.action}
            type="button"
            className={className}
            aria-pressed={saved ? b.pressed : undefined}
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
