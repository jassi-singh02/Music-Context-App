import { useRef } from 'react'
import { FACETS } from './browse'
import FilterRail from './FilterRail'
import { CloseButton } from '../icons'

// The filters behind a button, in a modal dialog so focus stays inside: a
// bottom sheet on phones, a box on the mood map.
function FilterSheet({ state, resultCount, ...rail }) {
  const dialog = useRef(null)
  const active = FACETS.reduce((n, f) => n + state[f.key].length, 0)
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
          <button type="button" className="button button--primary" onClick={() => dialog.current.close()}>
            Show {resultCount.toLocaleString()} {resultCount === 1 ? 'album' : 'albums'}
          </button>
        </div>
      </dialog>
    </>
  )
}

export default FilterSheet
