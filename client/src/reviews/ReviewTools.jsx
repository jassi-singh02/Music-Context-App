import Icon from '../icons'
import { chips } from './reviewFilters'

// Over the list: the "Rating + note" chip the page opens with, or, once
// that's off, the button that puts it back; then the other filters that are
// on. more: how many albums the chip is hiding.
function ReviewTools({ f, update, more, onClearAll }) {
  const active = chips(f)
  return (
    <div className="review-tools">
      {f.all && (
        <button type="button" className="quick-filter" onClick={() => update({ all: false })}>
          <Icon name="filter" size={13} />Reviews only
        </button>
      )}
      {(!f.all || active.length > 0) && (
        <ul className="chips" aria-label="Active filters">
          {!f.all && <RemoveChip className="chip--review" text="Rating + note" onClick={() => update({ all: true })} />}
          {active.map(c => <RemoveChip key={c.key} text={c.text} onClick={() => update(c.patch)} />)}
        </ul>
      )}
      {!f.all && more > 0 && (
        <button type="button" className="review-more" onClick={() => update({ all: true })}>
          {more.toLocaleString()} more rated, no note yet
        </button>
      )}
      {(active.length > 0 || f.q) && (
        <button type="button" className="clear-all" onClick={onClearAll}><Icon name="close" size={13} />Clear all</button>
      )}
    </div>
  )
}

function RemoveChip({ text, onClick, className = '' }) {
  return (
    <li>
      <button type="button" className={`chip chip--remove ${className}`.trim()} onClick={onClick}>
        {text} <span aria-hidden="true">×</span><span className="visually-hidden"> (remove filter)</span>
      </button>
    </li>
  )
}

export default ReviewTools
