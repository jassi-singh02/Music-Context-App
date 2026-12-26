import { useMemo } from 'react'
import { AlbumCard, AlbumRow } from './cards'
import {
  CLEAR_ALL, GROUPS, SORTS, applyFacets, artistLetter, defaults, filtersKey, groupAlbums, inOrder, orderOf, sortName,
} from './browse'
import { UndoToast } from '../RecCard'
import { useIsPhone, useFilters, useShelfToast } from './hooks'
import ActiveChips from './ActiveChips'
import FilterRail from './FilterRail'
import FilterSheet from './FilterSheet'
import ListHeader from './ListHeader'
import ShelfBar from './ShelfBar'

// Orders that aren't sorts you pick (orderOf).
const ORDER_NAMES = { best: 'Best match', shelf: 'Shelf order' }

function Select({ label, value, options, onChange }) {
  return (
    <label className="browse-select">
      <span>{label}</span>
      <select value={value} onChange={e => onChange(e.target.value)}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  )
}

// A–Z jump strip for list views ordered by artist.
function JumpStrip({ letters }) {
  function jump(letter) {
    const el = document.getElementById(`letter-${letter}`)
    if (el) {
      el.scrollIntoView({ block: 'start' })
      el.querySelector('a')?.focus({ preventScroll: true })
    }
  }
  return (
    <nav className="jump-strip" aria-label="Jump to artist letter">
      {letters.map(l => <button type="button" key={l} onClick={() => jump(l)}>{l}</button>)}
    </nav>
  )
}

// onReload(): the Collection changed (tags renamed, merged or deleted).
function BrowseView({ albums, savedShelves = [], state, update, onReload }) {
  const phone = useIsPhone()
  const { toast, undoSave, shelfSaved } = useShelfToast({ state, update, onReload })
  const { base, shelf, tagNames, counts, allCounts, toggle, rail } = useFilters({ albums, state, update, onReload })
  const order = orderOf(state, shelf)
  const results = useMemo(() => inOrder(applyFacets(base, state), order, state, shelf), [base, state, shelf, order])
  const groups = useMemo(() => groupAlbums(results, state.group), [results, state.group])
  const allQueued = results.length > 0 && results.every(a => a.queuedAt)

  const byArtist = state.group === 'artist' || (state.group === 'none' && (order === 'artist' || order === '-artist'))
  const list = state.layout === 'list'
  // The first album under each letter is the jump target.
  const firstOfLetter = new Map()
  if (byArtist) for (const a of results) { const l = artistLetter(a.artist); if (!firstOfLetter.has(l)) firstOfLetter.set(l, a.id) }
  const targetId = a => (byArtist && firstOfLetter.get(artistLetter(a.artist)) === a.id ? `letter-${artistLetter(a.artist)}` : undefined)

  // The Sort menu: the order a search or a shelf has until you pick one, then
  // every sort. A sort turned round in the list's headers is named as it is.
  const ownOrder = state.q ? 'best' : shelf ? 'shelf' : null
  const sortOptions = [...(ownOrder ? [[ownOrder, ORDER_NAMES[ownOrder]]] : []), ...SORTS.map(([v, name]) => (order === `-${v}` ? [order, sortName(order)] : [v, name]))]
  const setSort = sort => update(sort === ownOrder ? { sort: defaults().sort, sortChosen: false } : { sort, sortChosen: true })

  return (
    <div className={`browse${phone ? '' : ' browse--rail'}`}>
      {!phone && (
        <aside className="browse-rail" aria-label="Filters">
          <FilterRail {...rail} />
        </aside>
      )}
      <div className="browse-main">
        <div className="browse-toolbar">
          {phone && <FilterSheet {...rail} resultCount={results.length} onClearAll={() => update(CLEAR_ALL)} />}
          <Select label="Group by" value={state.group} options={GROUPS} onChange={group => update({ group })} />
          <Select label="Sort" value={order} options={sortOptions} onChange={setSort} />
          <div className="choices" role="group" aria-label="Layout">
            {[['grid', 'Grid'], ['list', 'List']].map(([v, text]) => (
              <button key={v} type="button" className={`choice${state.layout === v ? ' choice--on' : ''}`}
                aria-pressed={state.layout === v} onClick={() => update({ layout: v })}>
                {text}
              </button>
            ))}
          </div>
        </div>
        <ActiveChips state={state} shelf={shelf} update={update} tagNames={tagNames} />
        {/* Remounted when the filters change, which closes an open name box. */}
        <ShelfBar key={filtersKey(state)} state={state} savedShelves={savedShelves} tagNames={tagNames} update={update} onReload={onReload}
          onSaved={shelfSaved} />
        <p className="browse-count" aria-live="polite">
          {results.length === albums.length
            ? `${albums.length.toLocaleString()} albums`
            : `Showing ${results.length.toLocaleString()} of ${albums.length.toLocaleString()}`}
        </p>

        {results.length === 0 ? (
          <p className="status shelf-empty">
            Nothing matches{state.q ? ` “${state.q}”` : ''}. Try fewer filters or another spelling.
          </p>
        ) : (
          <div className={`browse-results${list && byArtist && phone ? ' browse-results--strip' : ''}${list && !phone ? ' browse-results--table' : ''}`}>
            {list && !phone && (
              <ListHeader order={order} onSort={setSort} all={allCounts} counts={counts} state={state} onToggle={toggle}
                onClear={key => update({ [key]: [] })} />
            )}
            {groups.map(g => (
              <section key={g.key} className="browse-group" aria-label={g.label ?? undefined}>
                {g.label && <h3 className="browse-group-title">{g.label} <span className="shelf-count">· {g.items.length}</span></h3>}
                {list ? (
                  <ul className="album-lines">{g.items.map(a => <AlbumRow key={a.id} album={a} id={targetId(a)} showQueued={!allQueued} styles={state.style} />)}</ul>
                ) : (
                  <ul className="album-grid">{g.items.map(a => <AlbumCard key={a.id} album={a} id={targetId(a)} showQueued={!allQueued} />)}</ul>
                )}
              </section>
            ))}
            {list && byArtist && phone && <JumpStrip letters={[...firstOfLetter.keys()]} />}
          </div>
        )}
        <UndoToast toast={toast} onUndo={undoSave} />
      </div>
    </div>
  )
}

export default BrowseView
