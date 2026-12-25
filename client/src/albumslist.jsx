import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import ShelfActions from './ShelfActions'
import { apiFetch } from './api'
import { findAlbumPath } from './shelf'

const PERIOD_OPTIONS = [
  { value: '7day',    label: 'Last 7 days',    phrase: 'in the last 7 days' },
  { value: '1month',  label: 'Last month',     phrase: 'in the last month' },
  { value: '3month',  label: 'Last 3 months',  phrase: 'in the last 3 months' },
  { value: '6month',  label: 'Last 6 months',  phrase: 'in the last 6 months' },
  { value: '12month', label: 'Last 12 months', phrase: 'in the last 12 months' },
  { value: 'overall', label: 'All time',       phrase: 'of all time' },
]

const SKELETON_ROWS = 10

function periodOption(period) {
  return PERIOD_OPTIONS.find(opt => opt.value === period) ?? PERIOD_OPTIONS[0]
}

function AlbumsList({ period, onPeriodChange, report, reportLoading, reportError, onGenerateReport }) {
  const [albums, setAlbums] = useState([])
  const [shelf, setShelf] = useState({}) // albumKey -> shelf entry (or lookup state)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')

  // The parent remounts this component (via `key`) whenever the period
  // changes, so initial state is always fresh and this effect only fetches.
  useEffect(() => {
    const controller = new AbortController()

    apiFetch(`/albums?period=${encodeURIComponent(period)}`, { signal: controller.signal })
      .then(data => {
        setAlbums(data)
        setIsLoading(false)
        // Which chart albums are already on the shelf. Missing state just means
        // every row shows as unsaved, so a failure here stays quiet.
        if (data.length === 0) return
        apiFetch('/shelf/lookup', {
          method: 'POST',
          signal: controller.signal,
          body: { albums: data.map(a => ({ artist: a.artist.name, title: a.name })) },
        })
          .then(states => {
            const next = {}
            data.forEach((a, i) => { if (states[i]) next[`${a.artist.name}::${a.name}`] = states[i] })
            setShelf(next)
          })
          .catch(() => {})
      })
      .catch(err => {
        // A newer request superseded this one; let it drive the state.
        if (err.name === 'AbortError') return
        setError(err.message)
        setIsLoading(false)
      })

    return () => controller.abort()
  }, [period])

  const { label: periodLabel, phrase: periodPhrase } = periodOption(period)
  const hasAlbums = !isLoading && !error && albums.length > 0

  let chartBody
  if (isLoading) {
    chartBody = (
      <ol className="album-list album-list--skeleton" aria-busy="true" aria-label="Loading albums">
        {Array.from({ length: SKELETON_ROWS }, (_, i) => (
          <li className="album-card" key={i}>
            <div className="album-row">
              <span className="album-rank">{String(i + 1).padStart(2, '0')}</span>
              <div className="album-cover skeleton" />
              <div className="album-info">
                <span className="skeleton skeleton-line skeleton-line--title" />
                <span className="skeleton skeleton-line skeleton-line--short" />
                <span className="skeleton skeleton-line skeleton-line--tiny" />
              </div>
            </div>
          </li>
        ))}
      </ol>
    )
  } else if (error) {
    chartBody = <p className="status status--error" role="alert">{error}</p>
  } else if (albums.length === 0) {
    chartBody = (
      <p className="status">
        No top albums found {periodPhrase}.
      </p>
    )
  } else {
    chartBody = (
      <ol className="album-list">
        {albums.map((album, i) => {
          const cover = album.image?.find(img => img.size === 'extralarge')?.['#text']
          const albumKey = `${album.artist.name}::${album.name}`

          return (
            <li className="album-card row-link" key={albumKey}>
              <div className="album-row">
                <span className="album-rank">{String(i + 1).padStart(2, '0')}</span>
                {cover ? (
                  <img className="album-cover" src={cover} alt="" loading="lazy" />
                ) : (
                  <div className="album-cover album-cover--empty" aria-hidden="true" />
                )}
                <div className="album-info">
                  <h3 className="album-name">
                    <Link className="row-link-target" to={shelf[albumKey] ? `/album/${shelf[albumKey].albumId}` : findAlbumPath(album.artist.name, album.name)}>{album.name}</Link>
                  </h3>
                  <p className="album-artist">{album.artist.name}</p>
                  <p className="album-playcount">{Number(album.playcount).toLocaleString()} plays</p>
                </div>
              </div>

              <div className="listening-actions">
                <ShelfActions
                  entry={shelf[albumKey] ?? null}
                  pick={{ source: 'lastfm', artist: album.artist.name, title: album.name }}
                  sourceType="lastfm"
                  label={album.name}
                  onChange={entry => setShelf(prev => ({ ...prev, [albumKey]: entry }))}
                />
              </div>
            </li>
          )
        })}
      </ol>
    )
  }

  return (
    <>
      <section className="chart" aria-labelledby="chart-title">
        <div className="section-head">
          <div className="section-head-text">
            <p className="eyebrow">Top albums</p>
            <h2 className="section-title" id="chart-title">{periodLabel}</h2>
          </div>
          <nav className="period-selector" aria-label="Time period">
            {PERIOD_OPTIONS.map(opt => (
              <button
                type="button"
                key={opt.value}
                className={`period-button${period === opt.value ? ' period-button--active' : ''}`}
                aria-current={period === opt.value ? 'true' : undefined}
                onClick={() => onPeriodChange(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </nav>
        </div>
        {chartBody}
      </section>

      {hasAlbums && (
        <section className="report" aria-labelledby="report-title">
          <div className="section-head">
            <div className="section-head-text">
              <p className="eyebrow">Listening report</p>
              <h2 className="section-title" id="report-title">What ties it together</h2>
            </div>
          </div>

          {report ? (
            <div className="report-body">
              <blockquote className="through-line">{report.throughLine}</blockquote>
              <p className="report-summary">{report.summary}</p>
            </div>
          ) : (
            <div className="report-empty">
              <p className="report-blurb">
                A short read on your top five {periodPhrase}: the thread connecting them and the shape of your listening.
              </p>
              {reportError && <p className="status status--error" role="alert">{reportError}</p>}
              <button
                type="button"
                className="button button--primary"
                onClick={onGenerateReport}
                disabled={reportLoading}
              >
                {reportLoading ? 'Writing the report…' : 'Generate report'}
              </button>
            </div>
          )}
          <p className="report-inbox">Recommendations arrive weekly in your <Link to="/inbox">Inbox</Link>.</p>
        </section>
      )}
    </>
  )
}

export default AlbumsList
