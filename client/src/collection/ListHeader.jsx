import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { FACETS, filterOptions, reverseSort, sortName, sortsDown } from './browse'
import { matchOptions } from '../../../shared/filter-search.mjs'
import FilterRow from './FilterRow'
import Icon from '../icons'

// The list's columns, in the order of AlbumRow's cells. sorts: [sort, name]
// each a button; facet: the filter the column's panel sets (the same one the
// rail does, so chips, links and saved shelves need nothing new).
const COLUMNS = [
  { key: 'main', sorts: [['title', 'Album'], ['artist', 'Artist']], facet: 'artist' },
  { key: 'style', sorts: [['style', 'Style']], facet: 'style' },
  { key: 'mood', sorts: [['energy', 'Energy'], ['feel', 'Feel']] },
  { key: 'year', sorts: [['year', 'Year']], facet: 'decade' },
  { key: 'label', sorts: [['label', 'Label']], facet: 'label' },
  { key: 'country', sorts: [['country', 'Country']], facet: 'country' },
  { key: 'listened', sorts: [['lastListened', 'Last listened']] },
  { key: 'plays', sorts: [['plays', 'Plays']] },
]

// Click to sort by a column, again to turn it round.
function SortButton({ sort, name, order, onSort }) {
  const on = order === sort || order === `-${sort}`
  const next = on ? reverseSort(order) : sort
  return (
    <button type="button" className={`list-sort${on ? ' is-on' : ''}`} aria-pressed={on} title={`Sort: ${sortName(next)}`} onClick={() => onSort(next)}>
      {name}
      {on && <Icon name={sortsDown(order) ? 'down' : 'up'} size={11} />}
      {on && <span className="visually-hidden"> (sorted: {sortName(order)})</span>}
    </button>
  )
}

// A column's values with a box to narrow them. Stays open while you pick
// several. What was picked when it opened comes first.
function ColumnPanel({ facet, options, selected, onToggle, onClear }) {
  const [query, setQuery] = useState('')
  const [first] = useState(selected)
  const input = useRef(null)
  useEffect(() => { input.current?.focus() }, [])

  const shown = query.trim() ? matchOptions(query, options).map(m => m.option)
    : [...options.filter(o => first.includes(o.value)), ...options.filter(o => !first.includes(o.value))]

  function onKeyDown(event) {
    if (event.key === 'Escape' && query) {
      event.stopPropagation() // clears the box; a second Escape closes the panel
      event.preventDefault()
      setQuery('')
    }
    if (event.key !== 'Enter') return
    event.preventDefault()
    const option = query.trim() && shown.find(o => o.count > 0 && !selected.includes(o.value))
    if (option) { onToggle(facet.key, option.value); setQuery('') }
  }

  const what = facet.label.toLowerCase()
  return (
    <>
      <input ref={input} type="search" className="column-find" value={query} placeholder={`Find a ${what}…`} aria-label={`Find a ${what}`}
        maxLength={60} autoComplete="off" onChange={e => setQuery(e.target.value)} onKeyDown={onKeyDown} />
      <ul className="filter-rows column-values">
        {shown.map(o => (
          <li key={o.value}>
            <FilterRow text={o.text} count={o.count} on={selected.includes(o.value)} onClick={() => onToggle(facet.key, o.value)} />
          </li>
        ))}
      </ul>
      {shown.length === 0 && <p className="filter-none">No {what} by that name.</p>}
      {selected.length > 0 && (
        <button type="button" className="k-tool k-tool--sm" onClick={() => { onClear(facet.key); input.current?.focus() }}>
          <Icon name="close" size={13} />Clear
        </button>
      )}
    </>
  )
}

function ColumnFilter({ facet, all, counts, selected, onToggle, onClear }) {
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  const button = useRef(null)
  const panelId = useId()
  const options = useMemo(() => (open ? filterOptions(facet, all, counts) : []), [open, facet, all, counts])

  // Escape, a click outside or tabbing out closes it.
  useEffect(() => {
    if (!open) return undefined
    const onOutside = e => { if (!box.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('pointerdown', onOutside)
    document.addEventListener('focusin', onOutside)
    return () => {
      document.removeEventListener('pointerdown', onOutside)
      document.removeEventListener('focusin', onOutside)
    }
  }, [open])
  function onKeyDown(event) {
    if (event.key === 'Escape' && open) { setOpen(false); button.current?.focus() }
  }

  const what = facet.label.toLowerCase()
  return (
    <span className="column-filter" ref={box} onKeyDown={onKeyDown}>
      <button type="button" ref={button} className={`list-filter${selected.length ? ' is-on' : ''}`} aria-expanded={open} aria-controls={panelId}
        aria-label={`Filter by ${what}${selected.length ? ` (${selected.length} on)` : ''}`} title={`Filter by ${what}`} onClick={() => setOpen(o => !o)}>
        <Icon name="filter" size={13} />
      </button>
      <span id={panelId}>
        {open && (
          <div className="column-panel" role="group" aria-label={`Filter by ${what}`}>
            <ColumnPanel facet={facet} options={options} selected={selected} onToggle={onToggle} onClear={onClear} />
          </div>
        )}
      </span>
    </span>
  )
}

// The list's column headers: sort by a column, or filter by it. all, counts,
// state and onToggle are the rail's; order is what the list is sorted by now.
function ListHeader({ order, onSort, all, counts, state, onToggle, onClear }) {
  return (
    <div className="list-head" role="group" aria-label="Sort and filter by column">
      {COLUMNS.map(({ key, sorts, facet }) => (
        <div key={key} className={`list-head-cell album-line-${key}`}>
          {sorts.map(([sort, name]) => <SortButton key={sort} sort={sort} name={name} order={order} onSort={onSort} />)}
          {facet && (
            <ColumnFilter facet={FACETS.find(f => f.key === facet)} all={all} counts={counts} selected={state[facet]}
              onToggle={onToggle} onClear={onClear} />
          )}
        </div>
      ))}
    </div>
  )
}

export default ListHeader
