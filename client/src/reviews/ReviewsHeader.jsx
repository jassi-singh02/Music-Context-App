import { HeaderPopover, SortButton } from '../collection/ListHeader'
import { ArtistPanel, DatePanel, RatingPanel, ReleasedPanel, TitlePanel } from './ReviewPanels'
import { SORT_RULES, ratingNarrowed } from './reviewFilters'

// Reviews' column headers, over ReviewRow's cells: click a name to sort by
// it (again to turn it round), ▽ to filter by it. Hidden on phones, where
// the Filters sheet holds the same panels.
function ReviewsHeader({ all, f, update }) {
  const sort = name => ({ sort: name, order: f.sort, onSort: s => update({ sort: s }), rules: SORT_RULES })
  const panel = { all, f, update }
  return (
    <div className="list-head review-head" role="group" aria-label="Sort and filter by column">
      <div className="list-head-cell review-cell-date">
        <SortButton {...sort('reviewed')} name="Reviewed" />
        <HeaderPopover label="Filter by when you listened" on={Boolean(f.from)} panelClass="column-panel--wide">
          <DatePanel {...panel} />
        </HeaderPopover>
      </div>
      <div className="list-head-cell review-cell-main">
        <SortButton {...sort('title')} name="Album" />
        <HeaderPopover label="Filter by album title" on={Boolean(f.title)}>
          <TitlePanel {...panel} />
        </HeaderPopover>
        <SortButton {...sort('artist')} name="Artist" />
        <HeaderPopover label="Filter by artist" on={f.artists.length > 0} count={f.artists.length}>
          <ArtistPanel {...panel} />
        </HeaderPopover>
      </div>
      <div className="list-head-cell review-cell-released">
        <SortButton {...sort('released')} name="Released" />
        <HeaderPopover label="Filter by release year" on={Boolean(f.rel)} panelClass="column-panel--end column-panel--wide">
          <ReleasedPanel {...panel} />
        </HeaderPopover>
      </div>
      <div className="list-head-cell review-cell-rating">
        <SortButton {...sort('rating')} name="Rating" />
        <HeaderPopover label="Filter by your rating" on={ratingNarrowed(f)} panelClass="column-panel--end column-panel--wide">
          <RatingPanel {...panel} />
        </HeaderPopover>
      </div>
    </div>
  )
}

export default ReviewsHeader
