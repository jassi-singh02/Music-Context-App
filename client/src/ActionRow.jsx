// The shelf actions on every album card (round 6). Not in the Collection:
// one [Add] button (Queue or Collect comes next). In the Collection:
// [+ Queue] / [Queue ✓] toggles the queue tag, and [Log] opens the log form.
function ActionRow({ entry, busy = false, adding = false, onAction, label }) {
  const inCollection = Boolean(entry) && !entry.archived && entry.inCollection !== false
  const buttons = inCollection
    ? [
        { action: 'queue', text: entry.queued ? 'Queue ✓' : '+ Queue', pressed: Boolean(entry.queued) },
        { action: 'log', text: 'Log' },
      ]
    : [{ action: 'add', text: 'Add', expanded: adding }]

  return (
    <div className="action-row" role="group" aria-label={label ? `Shelf actions for ${label}` : 'Shelf actions'}>
      {buttons.map(b => (
        <button
          key={b.action}
          type="button"
          className={['action-button', b.pressed && 'action-button--on', b.action === 'add' && 'action-button--default']
            .filter(Boolean).join(' ')}
          aria-pressed={b.pressed === undefined ? undefined : b.pressed}
          aria-expanded={b.expanded === undefined ? undefined : b.expanded}
          disabled={busy}
          onClick={() => onAction(b.action)}
        >
          {b.text}
        </button>
      ))}
    </div>
  )
}

export default ActionRow
