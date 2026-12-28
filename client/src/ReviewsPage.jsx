import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { apiFetch } from './api'
import Icon from './icons'
import { useIsPhone } from './collection/hooks'
import ReviewDialog from './reviews/ReviewDialog'
import ReviewRow from './reviews/ReviewRow'
import ReviewTools from './reviews/ReviewTools'
import ReviewsHeader from './reviews/ReviewsHeader'
import ReviewsFilterSheet from './reviews/ReviewsFilterSheet'
import StatsBand from './reviews/StatsBand'
import { DebouncedText } from './reviews/ReviewPanels'
import {
  DEFAULT_SORT, activeGroups, applyFilters, clearedFilters, entryDay, filterSearch, readFilters, shownEntry, sortAlbums,
} from './reviews/reviewFilters'

const PAGE = 100 // rows drawn at a time

function monthLabel(isoDate) {
  const [y, m] = isoDate.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { year: 'numeric', month: 'long' })
}

// Rows under their month, keeping the list's order (the Reviewed sort only).
function byMonth(items) {
  const months = []
  for (const item of items) {
    const day = entryDay(shownEntry(item))
    const key = day.slice(0, 7)
    if (months.at(-1)?.key !== key) months.push({ key, label: monthLabel(day), items: [] })
    months.at(-1).items.push(item)
  }
  return months
}

// Reviews: an album a row, with its review (its most recent log entry with
// both a rating and a note). Taking off the "Rating + note" chip adds the
// albums that only have a rating. A row opens the review in a pop-up. Click
// a header to sort, ▽ to filter (a month you logged it in, album, artist,
// release year, rating); the stats band's histogram and calendar set the
// same filters. It's all worked out here, from one load, and kept in the
// address: the pop-up too (?review=<album id>), so Back closes it.
function ReviewsPage() {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const phone = useIsPhone()
  const [data, setData] = useState(null) // { albums }
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0) // bumped after an edit or delete, so the stats refetch
  const openId = Number(params.get('review')) || null
  // The filters alone, tidied, so opening a review leaves the list as it is.
  const search = filterSearch(readFilters(params)).toString()
  const f = useMemo(() => readFilters(new URLSearchParams(search)), [search])

  // A new filter starts the list from the top again.
  const [limit, setLimit] = useState({ search, rows: PAGE })
  if (limit.search !== search) setLimit({ search, rows: PAGE })

  const load = useCallback(() => apiFetch('/log')
    .then(d => { setData(d); setError('') })
    .catch(err => setError(err.message)), [])

  useEffect(() => { load() }, [load])

  // patch: some of the filters; the rest stay as the address has them.
  const update = useCallback((patch, { replace = false } = {}) => {
    setParams(prev => filterSearch({ ...readFilters(prev), ...patch }), { replace })
  }, [setParams])

  function clearAll() {
    update(clearedFilters(f))
  }

  const all = useMemo(() => data?.albums ?? [], [data])
  const list = useMemo(() => sortAlbums(applyFilters(all, f), f.sort), [all, f])
  const order = useMemo(() => list.map(a => a.albumId), [list])
  const total = useMemo(() => all.filter(a => (f.all ? a.latest : a.review)).length, [all, f.all])
  const more = useMemo(() => applyFilters(all, { ...f, all: true }).filter(a => !a.review).length, [all, f])
  const filtering = activeGroups(f).length > 0
  const shown = list.slice(0, limit.rows)
  // Month headings go with the date order, but not with months picked: a
  // review can be from another month than the one you logged the album in.
  const headings = f.sort.replace(/^-/, '') === DEFAULT_SORT && !f.from
  const open = openId && all.find(a => a.albumId === openId && a.latest)

  const withReview = useCallback(albumId => {
    const to = new URLSearchParams(search)
    if (albumId) to.set('review', albumId)
    return to
  }, [search])
  const openReview = albumId => setParams(withReview(albumId), { state: { popup: true } })
  // The arrows change the open review without adding to the history.
  const stepTo = albumId => setParams(withReview(albumId), { replace: true, state: location.state })
  // Opened from here, closing goes back; opened by its address, it just closes.
  const closeReview = useCallback(() => {
    if (location.state?.popup) navigate(-1)
    else setParams(withReview(null), { replace: true })
  }, [location.state, navigate, setParams, withReview])

  // An address for an album with nothing to show.
  const missing = Boolean(data && openId && !open)
  useEffect(() => { if (missing) setParams(withReview(null), { replace: true }) }, [missing, setParams, withReview])

  // Closing leaves you on the row you were reading.
  const lastOpen = useRef(null)
  useEffect(() => {
    if (openId) lastOpen.current = openId
    else if (lastOpen.current) {
      document.getElementById(`review-${lastOpen.current}`)?.focus()
      lastOpen.current = null
    }
  }, [openId])

  function changed() {
    setVersion(v => v + 1)
    return load()
  }

  return (
    <section className="reviews" aria-labelledby="reviews-title">
      <header className="collection-head reviews-head">
        <h2 className="section-title" id="reviews-title">
          {/* The totals live in the stats band; the header counts only a filtered list. */}
          Reviews{data && filtering && <span className="collection-count"> · {list.length.toLocaleString()} of {total.toLocaleString()}</span>}
        </h2>
        <label className="collection-search reviews-search">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8"
            strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" />
          </svg>
          <DebouncedText value={f.q} onCommit={q => update({ q }, { replace: true })} label="Search your notes"
            placeholder="Search your notes…" />
        </label>
      </header>

      {data && <StatsBand version={version} all={all} f={f} update={update} />}

      {error && (
        <p className="status status--error" role="alert">
          {error} <button type="button" className="k-tool k-tool--sm" onClick={load}><Icon name="refresh" size={13} />Try again</button>
        </p>
      )}
      {!data && !error && <p className="status" aria-live="polite">Loading…</p>}

      {data && all.length === 0 && (
        <p className="status shelf-empty">
          Nothing logged yet. <strong>Log</strong> an album with a rating and a note, and its review shows up here.
        </p>
      )}

      {all.length > 0 && (
        <div className="review-list-wrap">
          {phone && <ReviewsFilterSheet all={all} f={f} update={update} onClearAll={clearAll} resultCount={list.length} />}
          <ReviewTools f={f} update={update} more={more} onClearAll={clearAll} />
          {!phone && <ReviewsHeader all={all} f={f} update={update} />}

          {list.length === 0 && (
            <p className="status shelf-empty">
              {more > 0 ? (
                <>
                  No reviews here yet: a review is a log entry with a rating and a note.{' '}
                  <button type="button" className="k-tool k-tool--sm" onClick={() => update({ all: true })}>Show {more.toLocaleString()} rated without a note</button>
                </>
              ) : filtering || f.q ? (
                <>
                  Nothing matches these filters.{' '}
                  <button type="button" className="k-tool k-tool--sm" onClick={clearAll}><Icon name="close" size={13} />Clear filters</button>
                </>
              ) : 'Nothing rated yet. A log entry with a rating and a note becomes the album’s review.'}
            </p>
          )}

          {headings
            ? byMonth(shown).map(month => (
              <div className="diary-month" key={month.key}>
                <h3 className="diary-month-title" id={`month-${month.key}`}>{month.label}</h3>
                <ol className="review-rows">
                  {month.items.map(a => <ReviewRow key={a.albumId} item={a} f={f} onOpen={openReview} />)}
                </ol>
              </div>
            ))
            : (
              <ol className="review-rows review-rows--flat">
                {shown.map(a => <ReviewRow key={a.albumId} item={a} f={f} onOpen={openReview} />)}
              </ol>
            )}

          {list.length > shown.length && (
            <p className="see-all">
              <button type="button" className="button" onClick={() => setLimit({ search, rows: limit.rows + PAGE })}>
                Show more ({(list.length - shown.length).toLocaleString()} to go)
              </button>
            </p>
          )}
        </div>
      )}

      {open && <ReviewDialog item={open} order={order} onStep={stepTo} onClose={closeReview} onChange={changed} />}
    </section>
  )
}

export default ReviewsPage
