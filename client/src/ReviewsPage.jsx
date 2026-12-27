import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { apiFetch } from './api'
import Icon from './icons'
import { useIsPhone } from './collection/hooks'
import ReviewRow from './reviews/ReviewRow'
import ReviewsHeader from './reviews/ReviewsHeader'
import ReviewsFilterSheet from './reviews/ReviewsFilterSheet'
import StatsBand from './reviews/StatsBand'
import { DebouncedText } from './reviews/ReviewPanels'
import {
  activeGroups, applyFilters, chips, clearedFilters, filterSearch, groupEntries, readFilters, sortEntries,
} from './reviews/reviewFilters'

const PAGE = 100 // rows drawn at a time

function monthLabel(isoDate) {
  const [y, m] = isoDate.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { year: 'numeric', month: 'long' })
}

// Rows under their month, keeping the list's order (the Listened sort only).
function byMonth(groups) {
  const months = []
  for (const g of groups) {
    const key = g.listenedOn.slice(0, 7)
    if (months.at(-1)?.key !== key) months.push({ key, label: monthLabel(g.listenedOn), groups: [] })
    months.at(-1).groups.push(g)
  }
  return months
}

// Reviews: every dated log entry, in columns like Browse all's list. Click
// a header to sort, ▽ to filter (when you listened, album, artist, release
// year, rating); the stats band's histogram and calendar set the same
// filters. Everything is kept in the address and worked out here, from one
// load. Undated "heard before" entries stay on the album page.
function ReviewsPage() {
  const [params, setParams] = useSearchParams()
  const phone = useIsPhone()
  const [data, setData] = useState(null) // { entries, total }
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0) // bumped after an edit or delete, so the stats refetch
  const search = params.toString()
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

  function changed() {
    load()
    setVersion(v => v + 1)
  }

  const all = useMemo(() => data?.entries ?? [], [data])
  const filtered = useMemo(() => applyFilters(all, f), [all, f])
  const groups = useMemo(() => groupEntries(sortEntries(filtered, f.sort)), [filtered, f.sort])
  const filtering = activeGroups(f).length > 0
  const shown = groups.slice(0, limit.rows)
  const byDate = f.sort.replace(/^-/, '') === 'listened'
  const active = chips(f)

  return (
    <section className="reviews" aria-labelledby="reviews-title">
      <header className="collection-head reviews-head">
        <h2 className="section-title" id="reviews-title">
          {/* The totals live in the stats band; the header counts only a filtered list. */}
          Reviews{data && filtering && <span className="collection-count"> · {filtered.length.toLocaleString()} of {all.length.toLocaleString()}</span>}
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

      {data && <StatsBand version={version} all={all} filtered={filtered} f={f} update={update} />}

      {error && (
        <p className="status status--error" role="alert">
          {error} <button type="button" className="k-tool k-tool--sm" onClick={load}><Icon name="refresh" size={13} />Try again</button>
        </p>
      )}
      {!data && !error && <p className="status" aria-live="polite">Loading…</p>}

      {data && all.length === 0 && (
        <p className="status shelf-empty">
          No listens logged yet. <strong>Log</strong> a listen with a date from any album and it shows up here.
          Undated “heard before” entries stay on the album page.
        </p>
      )}

      {all.length > 0 && (
        <div className="review-list-wrap">
          {phone && <ReviewsFilterSheet all={all} f={f} update={update} onClearAll={clearAll} resultCount={filtered.length} />}
          {(active.length > 0 || f.q) && (
            <ul className="chips active-chips" aria-label="Active filters">
              {(active.length > 1 || (active.length && f.q)) && (
                <li>
                  <button type="button" className="clear-all" onClick={clearAll}>
                    <Icon name="close" size={13} />Clear all
                  </button>
                </li>
              )}
              {active.map(c => (
                <li key={c.key}>
                  <button type="button" className="chip chip--remove" onClick={() => update(c.patch)}>
                    {c.text} <span aria-hidden="true">×</span><span className="visually-hidden"> (remove filter)</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {!phone && <ReviewsHeader all={all} f={f} update={update} />}

          {filtered.length === 0 && (
            <p className="status shelf-empty">
              Nothing matches these filters.{' '}
              <button type="button" className="k-tool k-tool--sm" onClick={clearAll}><Icon name="close" size={13} />Clear filters</button>
            </p>
          )}

          {byDate
            ? byMonth(shown).map(month => (
              <div className="diary-month" key={month.key}>
                <h3 className="diary-month-title" id={`month-${month.key}`}>{month.label}</h3>
                <ol className="review-rows">
                  {month.groups.map(g => <ReviewRow key={g.key} group={g} onChange={changed} onError={setError} />)}
                </ol>
              </div>
            ))
            : (
              <ol className="review-rows review-rows--flat">
                {shown.map(g => <ReviewRow key={g.key} group={g} onChange={changed} onError={setError} />)}
              </ol>
            )}

          {groups.length > shown.length && (
            <p className="see-all">
              <button type="button" className="button" onClick={() => setLimit({ search, rows: limit.rows + PAGE })}>
                Show more ({(groups.length - shown.length).toLocaleString()} to go)
              </button>
            </p>
          )}
          {data.total > all.length && (
            <p className="status">Showing your newest {all.length.toLocaleString()} of {data.total.toLocaleString()} entries.</p>
          )}
        </div>
      )}
    </section>
  )
}

export default ReviewsPage
