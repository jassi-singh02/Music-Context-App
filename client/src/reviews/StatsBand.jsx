import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { apiFetch } from '../api'
import { formatRating } from '../shelf'

const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1))

// Where a rating sits along the histogram, as a share of its width (the
// middle of its half-point bar).
const along = rating => `${((rating * 2 - 0.5) / 20) * 100}%`

// The top of the Reviews page: your ratings (all-time, dated or not, so
// Rate your Collection counts), the year in numbers with entries per month,
// and where you and the critics disagree most. version: bump to refetch
// after an edit or delete.
function StatsBand({ year, version }) {
  const [stats, setStats] = useState(null)

  useEffect(() => {
    let cancelled = false
    apiFetch(`/log/stats?year=${year}`)
      .then(s => { if (!cancelled) setStats(s) })
      .catch(() => {}) // the timeline still works without its stats
    return () => { cancelled = true }
  }, [year, version])

  if (!stats) return null
  const { ratings, unrated, versusCritics } = stats
  const y = stats.year
  const hasVersus = versusCritics.higher.length > 0 || versusCritics.lower.length > 0

  return (
    <section className="review-stats" aria-label="Your numbers">
      <div className="stats-block">
        <h3 className="stats-label">Your ratings</h3>
        {ratings.ratedCount > 0 ? <Histogram ratings={ratings} /> : <p className="stats-empty">Nothing rated yet.</p>}
        {ratings.ratedCount > 0 && (
          <p className="stats-note">
            <strong>{ratings.ratedCount.toLocaleString()}</strong> rated · average <strong>{formatRating(ratings.average)}</strong> · median <strong>{formatRating(ratings.median)}</strong>
          </p>
        )}
        {unrated > 0 && (
          <Link className="k-tool k-tool--sm stats-rate" to="/rate">
            {unrated.toLocaleString()} not rated yet · Rate your Collection →
          </Link>
        )}
      </div>

      <div className="stats-block">
        <h3 className="stats-label">{y.year} in numbers</h3>
        <dl className="stats-spec">
          <div><dt>Listens logged</dt><dd>{y.listens.toLocaleString()}</dd></div>
          <div><dt>Albums</dt><dd>{y.albums.toLocaleString()}</dd></div>
          <div><dt>With notes</dt><dd>{y.withNotes.toLocaleString()}</dd></div>
        </dl>
        {y.highest && (
          <p className="stats-note">
            Highest rated: <Link to={`/album/${y.highest.albumId}`}>{y.highest.title}</Link> · {formatRating(y.highest.rating)}
          </p>
        )}
        <Months year={y.year} counts={y.months} />
      </div>

      {hasVersus && (
        <div className="stats-block">
          <h3 className="stats-label">You vs critics</h3>
          <Versus title="Kinder than the critics" items={versusCritics.higher} />
          <Versus title="Harder than the critics" items={versusCritics.lower} />
        </div>
      )}
    </section>
  )
}

function Histogram({ ratings }) {
  const max = Math.max(...ratings.counts)
  const summary = ratings.counts
    .map((n, i) => (n ? `${formatRating((i + 1) / 2)}: ${n}` : null))
    .filter(Boolean)
    .join(', ')
  return (
    <div className="hist">
      <div className="hist-bars" role="img" aria-label={`Albums by rating: ${summary}`}>
        {ratings.counts.map((n, i) => (
          <span key={i} className="hist-bar" title={`${formatRating((i + 1) / 2)}: ${n} ${n === 1 ? 'album' : 'albums'}`}
            style={{ height: n ? `${Math.max(6, (n / max) * 100)}%` : 0 }} />
        ))}
        <span className="hist-mark hist-mark--avg" style={{ left: along(ratings.average) }} aria-hidden="true">
          <em>avg</em>
        </span>
        <span className="hist-mark hist-mark--med" style={{ left: along(ratings.median) }} aria-hidden="true">
          <em>med</em>
        </span>
      </div>
      <div className="hist-axis" aria-hidden="true"><span>0.5</span><span>5</span><span>10</span></div>
    </div>
  )
}

// Listens per month; a month with entries jumps to its heading below.
function Months({ year, counts }) {
  const max = Math.max(1, ...counts)
  function jump(i) {
    const id = `month-${year}-${String(i + 1).padStart(2, '0')}`
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  return (
    <ol className="months" aria-label={`Listens logged per month in ${year}`}>
      {counts.map((n, i) => {
        const name = MONTHS[i].toLocaleDateString(undefined, { month: 'long' })
        return (
          <li key={i}>
            <button type="button" className="month" disabled={n === 0} onClick={() => jump(i)}
              aria-label={`${name}: ${n} ${n === 1 ? 'listen' : 'listens'}`} title={`${name}: ${n}`}>
              <span className="month-bar"><span style={{ height: n ? `${Math.max(12, (n / max) * 100)}%` : 0 }} /></span>
              <span className="month-letter" aria-hidden="true">{name.slice(0, 1)}</span>
            </button>
          </li>
        )
      })}
    </ol>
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
