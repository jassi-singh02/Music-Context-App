import { useRef } from 'react'
import { FACETS, activeFilterCount } from './browse'
import FilterRail from './FilterRail'
import Icon, { CloseButton } from '../icons'

// The filters behind a button, in a modal dialog so focus stays inside: a
// bottom sheet on phones, a box on the mood map. With two or more filters on,
// Clear all sits in the footer beside Show, where the thumb already is.
function FilterSheet({ state, resultCount, onClearAll, ...rail }) {
  const dialog = useRef(null)
  const show = useRef(null)
  const active = FACETS.reduce((n, f) => n + state[f.key].length, 0)
  const clearable = activeFilterCount(state) > 1
  function clearAll() {
    onClearAll()
    show.current?.focus() // Clear all goes away once it's done
  }
  return (
    <>
      <button type="button" className="chip chip--button" onClick={() => dialog.current.showModal()}>
        Filters{active > 0 ? ` · ${active}` : ''}
      </button>
      <dialog ref={dialog} className="filter-sheet" aria-labelledby="filter-sheet-title"
        onClick={e => { if (e.target === dialog.current) dialog.current.close() }}>
        <div className="filter-sheet-body">
          <div className="filter-sheet-head">
            <h3 className="shelf-title" id="filter-sheet-title">Filters</h3>
            <CloseButton onClick={() => dialog.current.close()} />
          </div>
          <FilterRail state={state} {...rail} />
        </div>
        <div className="filter-sheet-foot">
          {clearable && (
            <button type="button" className="button filter-sheet-clear" onClick={clearAll}>
              <Icon name="close" size={14} />Clear all
            </button>
          )}
          <button ref={show} type="button" className="button button--primary" onClick={() => dialog.current.close()}>
            Show {resultCount.toLocaleString()} {resultCount === 1 ? 'album' : 'albums'}
          </button>
        </div>
      </dialog>
    </>
  )
}

export default FilterSheet
