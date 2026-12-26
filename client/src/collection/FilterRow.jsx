// One value: a full-width toggle. Values that would give no albums are greyed
// out, unless picked (so they can be taken off again).
function FilterRow({ text, count, on, onClick }) {
  return (
    <button type="button" className={`filter-row${on ? ' is-on' : ''}`} aria-pressed={on} disabled={count === 0 && !on} onClick={onClick}>
      <span className="filter-row-name">{text}</span>
      <span className="filter-row-count">{count.toLocaleString()}<span className="visually-hidden"> {count === 1 ? 'album' : 'albums'}</span></span>
    </button>
  )
}

export default FilterRow
