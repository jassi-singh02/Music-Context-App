import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { apiFetch } from '../api'
import { formatRating } from '../shelf'
import MonthCalendar from './MonthCalendar'
import RangeHistogram from './RangeHistogram'
import { RATING_MIN, RATING_MAX, activeGroups, dateLabel, monthCounts, numbers } from './reviewFilters'

// Where a rating sits along the histogram, as a share of its width (the
// middle of its half-point bar).
const along = rating => `${((rating * 2 - 0.5) / 20) * 100}%`

// The top of the Reviews page. Your ratings (all-time from the server, dated
// or not, so Rate your Collection counts) and the calendar of every dated
// listen stay whole; dragging the one or clicking the other sets the same
// filters as the column headers. "In numbers" follows the filters. all: every
// logged album. version: bump to refetch after an edit or delete.
function StatsBand({ version, all, f, update }) {
  const [stats, setStats] = useState(null)
  const rows = useMemo(() => monthCounts(all), [all])
  const shown = useMemo(() => numbers(all, f), [all, f])

  useEffect(() => {
    let cancelled = false
    apiFetch('/log/stats')
      .then(s => { if (!cancelled) setStats(s) })
      .catch(() => {}) // the list still works without its stats
    return () => { cancelled = true }
  }, [version])

  const others = activeGroups(f).filter(g => g !== 'date').length > 0
  const scope = f.from ? dateLabel(f.from, f.to) : 'All time'
  const hasVersus = stats && (stats.versusCritics.higher.length > 0 || stats.versusCritics.lower.length > 0)

  return (
    <section className="review-stats" aria-label="Your numbers">
      {stats && (
        <div className="stats-block">
          <h3 className="stats-label">Your ratings</h3>
          {stats.ratings.ratedCount > 0 ? (
            <>
              <RangeHistogram counts={stats.ratings.counts} min={RATING_MIN} max={RATING_MAX} step={0.5} low={f.rmin} high={f.rmax}
                label="Show albums rated" format={formatRating} onChange={(rmin, rmax, opts) => update({ rmin, rmax }, opts)}>
                <span className="hist-mark hist-mark--avg" style={{ left: along(stats.ratings.average) }} aria-hidden="true"><em>avg</em></span>
                <span className="hist-mark hist-mark--med" style={{ left: along(stats.ratings.median) }} aria-hidden="true"><em>med</em></span>
              </RangeHistogram>
              <p className="stats-note">
                <strong>{stats.ratings.ratedCount.toLocaleString()}</strong> rated · average <strong>{formatRating(stats.ratings.average)}</strong> · median <strong>{formatRating(stats.ratings.median)}</strong>
              </p>
            </>
          ) : <p className="stats-empty">Nothing rated yet.</p>}
          {stats.unrated > 0 && (
            <Link className="k-tool k-tool--sm stats-rate" to="/rate">
              {stats.unrated.toLocaleString()} not rated yet · Rate your Collection →
            </Link>
          )}
        </div>
      )}

      <div className="stats-block">
        <h3 className="stats-label">
          {scope} in numbers{others && <span className="stats-scope"> · filtered</span>}
        </h3>
        <dl className="stats-spec">
          <div><dt>Listens logged</dt><dd>{shown.listens.toLocaleString()}</dd></div>
          <div><dt>Albums logged</dt><dd>{shown.albums.toLocaleString()}</dd></div>
          <div><dt>Reviews</dt><dd>{shown.reviews.toLocaleString()}</dd></div>
        </dl>
        {shown.highest && (
          <p className="stats-note">
            Highest rated: <Link to={`/album/${shown.highest.albumId}`}>{shown.highest.title}</Link> · {formatRating(shown.highest.rating)}
          </p>
        )}
        <MonthCalendar rows={rows} from={f.from} to={f.to} onChange={(from, to) => update({ from, to })} />
      </div>

      {hasVersus && (
        <div className="stats-block">
          <h3 className="stats-label">You vs critics</h3>
          <Versus title="Kinder than the critics" items={stats.versusCritics.higher} />
          <Versus title="Harder than the critics" items={stats.versusCritics.lower} />
        </div>
      )}
    </section>
  )
}

function Versus({ title, items }) {
  if (items.length === 0) return null
  return (
    <div className="versus">
      <p className="versus-title">{title}</p>
      <ul className="versus-list">
        {items.map(v => (
          <li key={v.albumId}>
            <Link to={`/album/${v.albumId}`}>{v.title}</Link>
            <span className="versus-scores">you <strong>{formatRating(v.yours)}</strong> · critics {formatRating(v.critics)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export default StatsBand
