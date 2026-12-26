import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { apiFetch } from './api'
import Icon from './icons'
import ReviewCard from './reviews/ReviewCard'
import StatsBand from './reviews/StatsBand'

const RATINGS = [['9plus', '9+'], ['7to8', '7–8.5'], ['under7', 'Under 7'], ['unrated', 'Unrated']]
const SORTS = [['newest', 'Newest first'], ['oldest', 'Oldest first'], ['high', 'Highest rated'], ['low', 'Lowest rated']]
const FILTER_KEYS = ['q', 'rating', 'notes', 'sort']
const THIS_YEAR = new Date().getFullYear()

function monthLabel(isoDate) {
  const [y, m] = isoDate.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { year: 'numeric', month: 'long' })
}

// Consecutive entries for the same album on the same day share one card.
function groupEntries(entries) {
  const groups = []
  for (const e of entries) {
    const last = groups.at(-1)
    if (last && last.albumId === e.albumId && last.listenedOn === e.listenedOn) last.entries.push(e)
    else groups.push({ key: e.id, albumId: e.albumId, album: e.album, listenedOn: e.listenedOn, entries: [e] })
  }
  return groups
}

// Cards under their month, keeping the list's order (date sorts only).
function byMonth(groups) {
  const months = []
  for (const g of groups) {
    const key = g.listenedOn.slice(0, 7)
    if (months.at(-1)?.key !== key) months.push({ key, label: monthLabel(g.listenedOn), groups: [] })
    months.at(-1).groups.push(g)
  }
  return months
}

// Reviews: your dated log entries as diary cards, one year at a time, with
// search (every year), a rating filter, notes only and sort, all kept in the
// address. Undated "heard before" entries stay on the album page.
function ReviewsPage() {
  const [params, setParams] = useSearchParams()
  const [data, setData] = useState(null) // { entries, total, years, query }
  const [error, setError] = useState('')
  const [loadingMore, setLoadingMore] = useState(false)
  const [version, setVersion] = useState(0) // bumped after an edit or delete, so the stats refetch
  const [text, setText] = useState(params.get('q') ?? '')

  const q = params.get('q')?.trim() ?? ''
  // Back and Forward change the search in the address: the box follows.
  const [shownQ, setShownQ] = useState(q)
  if (q !== shownQ) {
    setShownQ(q)
    if (text.trim() !== q) setText(q)
  }
  const rating = params.get('rating') ?? ''
  const notes = params.get('notes') === '1'
  const sort = params.get('sort') ?? 'newest'
  const years = data?.years ?? []
  // This year, unless you pick another or this year has nothing yet.
  const yearParam = Number(params.get('year')) || null
  const year = yearParam ?? (years.length && !years.includes(THIS_YEAR) ? years[0] : THIS_YEAR)
  const byRating = sort === 'high' || sort === 'low'

  const query = new URLSearchParams()
  if (q) query.set('q', q)
  else query.set('year', String(year))
  if (rating) query.set('rating', rating)
  if (notes) query.set('notes', '1')
  if (sort !== 'newest') query.set('sort', sort)
  const queryString = query.toString()

  const load = useCallback(() => apiFetch(`/log?${queryString}`)
    .then(d => { setData({ ...d, query: queryString }); setError('') })
    .catch(err => setError(err.message)), [queryString])

  useEffect(() => { load() }, [load])

  // Typing waits a moment before it searches; the address follows.
  useEffect(() => {
    if (text.trim() === q) return undefined
    const timer = setTimeout(() => update({ q: text.trim() || null }, { replace: true }), 250)
    return () => clearTimeout(timer)
  })

  function update(patch, { replace = false } = {}) {
    setParams(prev => {
      const next = new URLSearchParams(prev)
      for (const [key, value] of Object.entries(patch)) {
        if (value === null || value === '' || value === false) next.delete(key)
        else next.set(key, String(value))
      }
      return next
    }, { replace })
  }

  function clearFilters() {
    setText('')
    update(Object.fromEntries(FILTER_KEYS.map(k => [k, null])))
  }

  function changed() {
    load()
    setVersion(v => v + 1)
  }

  function loadMore() {
    setLoadingMore(true)
    apiFetch(`/log?${queryString}&offset=${data.entries.length}`)
      .then(d => setData(prev => ({ ...prev, entries: [...prev.entries, ...d.entries], total: d.total })))
      .catch(err => setError(err.message))
      .finally(() => setLoadingMore(false))
  }

  const filtered = Boolean(q || rating || notes)
  const current = data?.query === queryString ? data : null
  const groups = current ? groupEntries(current.entries) : []
  const scope = q ? `matching “${q}”` : `in ${year}`

  return (
    <section className="reviews" aria-labelledby="reviews-title">
      <header className="collection-head reviews-head">
        <h2 className="section-title" id="reviews-title">
          {/* The year's count lives in the stats band; the header counts only a search or filter. */}
          Reviews{current && (filtered || q) && <span className="collection-count"> · {current.total.toLocaleString()} {scope}</span>}
        </h2>
        <label className="collection-search reviews-search">
          <span className="visually-hidden">Search your reviews</span>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8"
            strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" />
          </svg>
          <input type="search" placeholder="Search albums, artists and your notes…" value={text}
            onChange={e => setText(e.target.value)} maxLength={100} autoComplete="off" />
        </label>
      </header>

      <StatsBand year={year} version={version} />

      <div className="reviews-tools">
        {years.length > 0 && (
          <nav className="choices reviews-years" aria-label="Year">
            {years.map(y => (
              <button key={y} type="button" className={`choice${!q && y === year ? ' choice--on' : ''}`}
                aria-pressed={!q && y === year} onClick={() => { setText(''); update({ year: y === THIS_YEAR ? null : y, q: null }) }}>
                {y}
              </button>
            ))}
          </nav>
        )}
        <div className="choices" role="group" aria-label="Rating">
          {RATINGS.map(([value, label]) => (
            <button key={value} type="button" className={`choice${rating === value ? ' choice--on' : ''}`}
              aria-pressed={rating === value} onClick={() => update({ rating: rating === value ? null : value })}>
              {label}
            </button>
          ))}
        </div>
        <label className="check">
          <input type="checkbox" checked={notes} onChange={e => update({ notes: e.target.checked ? '1' : null })} />
          With notes only
        </label>
        <label className="browse-select">
          <span>Sort</span>
          <select value={sort} onChange={e => update({ sort: e.target.value === 'newest' ? null : e.target.value })}>
            {SORTS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </label>
        {(filtered || sort !== 'newest') && (
          <button type="button" className="clear-all" onClick={clearFilters}>
            <Icon name="close" size={13} />Clear all
          </button>
        )}
      </div>

      {error && (
        <p className="status status--error" role="alert">
          {error} <button type="button" className="k-tool k-tool--sm" onClick={load}><Icon name="refresh" size={13} />Try again</button>
        </p>
      )}
      {!current && !error && <p className="status" aria-live="polite">Loading…</p>}

      {current?.total === 0 && (
        <p className="status shelf-empty">
          {filtered
            ? <>No reviews {scope} with these filters. <button type="button" className="k-tool k-tool--sm" onClick={clearFilters}><Icon name="close" size={13} />Clear filters</button></>
            : years.length === 0
              ? <>No listens logged yet. <strong>Log</strong> a listen with a date from any album and it shows up here. Undated “heard before” entries stay on the album page.</>
              : <>Nothing logged in {year} yet.</>}
        </p>
      )}

      {current && (byRating
        ? <ol className="review-list">{groups.map(g => <ReviewCard key={g.key} group={g} onChange={changed} onError={setError} />)}</ol>
        : byMonth(groups).map(month => (
          <div className="diary-month" key={month.key}>
            <h3 className="diary-month-title" id={`month-${month.key}`}>{month.label}</h3>
            <ol className="review-list">
              {month.groups.map(g => <ReviewCard key={g.key} group={g} onChange={changed} onError={setError} />)}
            </ol>
          </div>
        )))}

      {current && current.entries.length < current.total && (
        <p className="see-all">
          <button type="button" className="button" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? 'Loading…' : 'Show more entries'}
          </button>
        </p>
      )}
    </section>
  )
}

export default ReviewsPage
