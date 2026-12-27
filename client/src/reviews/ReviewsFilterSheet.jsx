import { useRef, useState } from 'react'
import Icon, { CloseButton } from '../icons'
import { ArtistPanel, DatePanel, RatingPanel, ReleasedPanel, TitlePanel } from './ReviewPanels'
import { REVIEW_SORTS, activeGroups, chips } from './reviewFilters'

// Phones: the column panels behind a Filters button, in a bottom sheet
// (as Browse all's FilterSheet), with sort as a select beside it. The
// panels mount only while the sheet is open.
function ReviewsFilterSheet({ all, f, update, onClearAll, resultCount }) {
  const dialog = useRef(null)
  const show = useRef(null)
  const [open, setOpen] = useState(false)
  const active = chips(f).length
  const panel = { all, f, update, autoFocus: false }

  function close() { dialog.current?.close() }

  return (
    <div className="review-phone-tools">
      <button type="button" className="chip chip--button" onClick={() => { setOpen(true); dialog.current.showModal() }}>
        Filters{active > 0 ? ` · ${active}` : ''}
      </button>
      <label className="browse-select">
        <span>Sort</span>
        <select value={f.sort} onChange={e => update({ sort: e.target.value })}>
          {REVIEW_SORTS.flatMap(([key, name, reversed]) => [
            <option key={key} value={key}>{name}</option>,
            <option key={`-${key}`} value={`-${key}`}>{reversed}</option>,
          ])}
        </select>
      </label>
      <dialog ref={dialog} className="filter-sheet review-sheet" aria-labelledby="review-sheet-title" onClose={() => setOpen(false)}
        onClick={e => { if (e.target === dialog.current) close() }}>
        <div className="filter-sheet-body">
          <div className="filter-sheet-head">
            <h3 className="shelf-title" id="review-sheet-title">Filters</h3>
            <CloseButton onClick={close} />
          </div>
          {open && (
            <>
              <section className="filter-group review-sheet-group" aria-labelledby="sheet-listened">
                <h4 className="facet-legend" id="sheet-listened">When you listened</h4>
                <DatePanel {...panel} />
              </section>
              <section className="filter-group review-sheet-group" aria-labelledby="sheet-rating">
                <h4 className="facet-legend" id="sheet-rating">Your rating</h4>
                <RatingPanel {...panel} />
              </section>
              <section className="filter-group review-sheet-group" aria-labelledby="sheet-artist">
                <h4 className="facet-legend" id="sheet-artist">Artist</h4>
                <ArtistPanel {...panel} />
              </section>
              <section className="filter-group review-sheet-group" aria-labelledby="sheet-released">
                <h4 className="facet-legend" id="sheet-released">Released</h4>
                <ReleasedPanel {...panel} />
              </section>
              <section className="filter-group review-sheet-group" aria-labelledby="sheet-title">
                <h4 className="facet-legend" id="sheet-title">Album title</h4>
                <TitlePanel {...panel} />
              </section>
            </>
          )}
        </div>
        <div className="filter-sheet-foot">
          {activeGroups(f).length > 0 && (
            <button type="button" className="button filter-sheet-clear" onClick={() => { onClearAll(); show.current?.focus() }}>
              <Icon name="close" size={14} />Clear all
            </button>
          )}
          <button ref={show} type="button" className="button button--primary" onClick={close}>
            Show {resultCount.toLocaleString()} {resultCount === 1 ? 'entry' : 'entries'}
          </button>
        </div>
      </dialog>
    </div>
  )
}

export default ReviewsFilterSheet
