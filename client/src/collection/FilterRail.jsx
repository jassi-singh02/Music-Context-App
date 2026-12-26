import { useId, useMemo, useRef, useState } from 'react'
import { MORE_FACETS, RAIL_FACETS, facetLabel, filterOptions } from './browse'
import { searchFilters } from '../../../shared/filter-search.mjs'
import ManageTags from './ManageTags'
import FilterRow from './FilterRow'
import Icon from '../icons'

const PREVIEW = 5 // values a filter shows before "Show all"
const PER_GROUP = 5 // matches per filter in "Find a filter"
const BAR_MAX = 44 // px, the busiest decade's bar

const albumsText = n => `${n.toLocaleString()} ${n === 1 ? 'album' : 'albums'}`

function MoreButton({ open, onClick, children }) {
  return (
    <button type="button" className="k-more facet-more" onClick={onClick} aria-expanded={open}>
      {children}
      <span className={`k-more-chev${open ? ' is-open' : ''}`} aria-hidden="true"><Icon name="chevron" size={12} /></span>
    </button>
  )
}

function FilterGroup({ label, hint, children }) {
  const id = useId()
  return (
    <div className="filter-group" role="group" aria-labelledby={id}>
      <p className="facet-legend" id={id}>{label}{hint && <span className="facet-hint"> · {hint}</span>}</p>
      {children}
    </div>
  )
}

function FacetRows({ facet, counts, selected, onToggle, tagNames }) {
  const [open, setOpen] = useState(false)
  // Picked values always show: past the preview, and with no albums left.
  const listed = new Set(counts.map(([value]) => value))
  const values = [...counts, ...selected.filter(v => !listed.has(v)).map(v => [v, 0])]
  if (!values.length) return null
  const shown = open ? values : values.filter(([value], i) => i < PREVIEW || selected.includes(value))
  return (
    <FilterGroup label={facet.label}>
      <ul className="filter-rows">
        {shown.map(([value, count]) => (
          <li key={value}>
            <FilterRow text={facetLabel(facet.key, value, tagNames)} count={count} on={selected.includes(value)}
              onClick={() => onToggle(facet.key, value)} />
          </li>
        ))}
      </ul>
      {values.length > PREVIEW && (
        <MoreButton open={open} onClick={() => setOpen(o => !o)}>{open ? 'Show fewer' : `Show all ${values.length}`}</MoreButton>
      )}
    </FilterGroup>
  )
}

// Your tags, as tickets. Picking several asks for albums with all of them.
function TagFilter({ facet, counts, selected, onToggle, tagNames, onTagsChanged }) {
  if (!counts.length && !selected.length) return null
  return (
    <FilterGroup label={facet.label} hint="match all">
      <ul className="tag-filter">
        {counts.map(([value, count]) => {
          const on = selected.includes(value)
          return (
            <li key={value}>
              <button type="button" className={`tag-toggle${on ? ' is-on' : ''}`} aria-pressed={on} disabled={count === 0 && !on}
                onClick={() => onToggle(facet.key, value)}>
                <span className="ticket ticket--tag">{facetLabel(facet.key, value, tagNames)} {count}</span>
                <span className="visually-hidden"> {count === 1 ? 'album' : 'albums'}</span>
              </button>
            </li>
          )
        })}
      </ul>
      <ManageTags onChanged={onTagsChanged} />
    </FilterGroup>
  )
}

// Energy or Feel: one button per word. Hidden until the Collection has scores.
// Albums without one ("No mood score") are found by name or from the mood map.
function MoodFilter({ facet, all, counts, selected, onToggle }) {
  const words = facet.options.filter(value => value !== 'unscored')
  if (!all.some(([value]) => words.includes(value))) return null
  const now = new Map(counts)
  return (
    <FilterGroup label={facet.label}>
      <div className="mood-choices">
        {words.map(value => {
          const count = now.get(value) ?? 0
          const on = selected.includes(value)
          return (
            <button key={value} type="button" className={`mood-choice${on ? ' is-on' : ''}`} aria-pressed={on} disabled={count === 0 && !on}
              onClick={() => onToggle(facet.key, value)}>
              {facetLabel(facet.key, value)}
              <span className="mood-choice-count">{count}<span className="visually-hidden"> {count === 1 ? 'album' : 'albums'}</span></span>
            </button>
          )
        })}
      </div>
    </FilterGroup>
  )
}

// Decades, oldest first, as a small bar chart you can click. Every decade in
// the Collection keeps its place, so the chart doesn't jump as you filter.
function DecadeFilter({ facet, all, counts, selected, onToggle }) {
  const now = new Map(counts)
  const decades = all.map(([value]) => value).sort()
  if (!decades.length) return null
  const most = Math.max(1, ...now.values())
  return (
    <FilterGroup label={facet.label}>
      <ul className="decade-bars">
        {decades.map(value => {
          const count = now.get(value) ?? 0
          const on = selected.includes(value)
          return (
            <li key={value}>
              <button type="button" className={`decade-bar${on ? ' is-on' : ''}`} aria-pressed={on} disabled={count === 0 && !on}
                aria-label={`${value}, ${albumsText(count)}`} title={`${value}: ${albumsText(count)}`} onClick={() => onToggle(facet.key, value)}>
                <span className="decade-bar-fill" style={{ height: count ? Math.max(4, Math.round((count / most) * BAR_MAX)) : 1 }} />
                <span className="decade-bar-name">{value.slice(2)}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </FilterGroup>
  )
}

// The filters: a box that finds any of them by name, then the ones you're
// likely to use, then the rest folded away. In the rail, and in the phone's
// filter sheet. all: counts over the whole Collection with no filters on, so
// the box can find values your other filters rule out (and say so).
function FilterRail({ all, counts, state, onToggle, tagNames, onTagsChanged }) {
  const [query, setQuery] = useState('')
  const [moreOpen, setMoreOpen] = useState(false)
  const input = useRef(null)
  const listId = useId()

  const groups = useMemo(() => [...RAIL_FACETS, ...MORE_FACETS].map(f => ({
    key: f.key, label: f.label, options: filterOptions(f, all, counts, tagNames),
  })), [all, counts, tagNames])
  const found = useMemo(() => searchFilters(query, groups, { perGroup: PER_GROUP }), [query, groups])
  const searching = query.trim() !== ''
  const total = found.reduce((n, g) => n + g.options.length + g.more, 0)

  const isOn = (key, value) => state[key].includes(value)
  function pick(key, value) {
    onToggle(key, value)
    setQuery('')
    input.current?.focus()
  }

  // Enter picks the first match you can pick and haven't already.
  function onKeyDown(event) {
    if (event.key === 'Escape' && query) {
      event.preventDefault() // clears the box; a second Escape closes the phone sheet
      setQuery('')
    }
    if (event.key !== 'Enter') return
    event.preventDefault()
    for (const g of found) {
      const option = g.options.find(o => o.count > 0 && !isOn(g.key, o.value))
      if (option) return pick(g.key, option.value)
    }
  }

  const morePicked = MORE_FACETS.some(f => state[f.key].length > 0)
  const showMore = moreOpen || morePicked
  const rows = f => (
    <FacetRows key={f.key} facet={f} counts={counts[f.key]} selected={state[f.key]} onToggle={onToggle} tagNames={tagNames} />
  )

  return (
    <>
      <div className="filter-find">
        <label className="visually-hidden" htmlFor={`${listId}-find`}>Find a filter</label>
        <Icon name="filter" size={15} />
        <input ref={input} id={`${listId}-find`} type="search" value={query} placeholder="Find a filter…" maxLength={60} autoComplete="off"
          onChange={e => setQuery(e.target.value)} onKeyDown={onKeyDown} aria-controls={listId} />
      </div>
      <p className="visually-hidden" aria-live="polite">
        {searching ? `${total} ${total === 1 ? 'filter matches' : 'filters match'}` : ''}
      </p>
      <div id={listId} className="filter-groups">
        {searching && found.length === 0 && <p className="filter-none">No style, label, artist or other filter by that name.</p>}
        {searching && found.map(g => (
          <FilterGroup key={g.key} label={g.label}>
            <ul className="filter-rows">
              {g.options.map(o => (
                <li key={o.value}>
                  <FilterRow text={o.text} count={o.count} on={isOn(g.key, o.value)} onClick={() => pick(g.key, o.value)} />
                </li>
              ))}
            </ul>
            {g.more > 0 && <p className="filter-none">{g.more} more. Keep typing to narrow it down.</p>}
          </FilterGroup>
        ))}
        {!searching && RAIL_FACETS.map(f => {
          const props = { facet: f, counts: counts[f.key], selected: state[f.key], onToggle }
          if (f.key === 'tag') return <TagFilter key={f.key} {...props} tagNames={tagNames} onTagsChanged={onTagsChanged} />
          if (f.key === 'energy' || f.key === 'feel') return <MoodFilter key={f.key} {...props} all={all[f.key]} />
          if (f.key === 'decade') return <DecadeFilter key={f.key} {...props} all={all[f.key]} />
          return rows(f)
        })}
        {!searching && (
          <div className="filter-more">
            {/* Stays open while one of its filters is on. */}
            {!morePicked && <MoreButton open={moreOpen} onClick={() => setMoreOpen(o => !o)}>More filters</MoreButton>}
            {showMore && MORE_FACETS.map(rows)}
          </div>
        )}
      </div>
    </>
  )
}

export default FilterRail
