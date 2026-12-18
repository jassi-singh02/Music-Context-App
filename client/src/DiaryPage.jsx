import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import Cover from './Cover'
import { apiFetch } from './api'
import { formatRating } from './shelf'

function monthLabel(isoDate) {
  const [y, m] = isoDate.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { year: 'numeric', month: 'long' })
}

// Consecutive entries grouped under their month, keeping newest-first order.
function byMonth(entries) {
  const groups = []
  for (const e of entries) {
    const key = e.listenedOn.slice(0, 7)
    if (groups.at(-1)?.key !== key) groups.push({ key, label: monthLabel(e.listenedOn), entries: [] })
    groups.at(-1).entries.push(e)
  }
  return groups
}

// Every log entry, newest first: the listening diary.
function DiaryPage() {
  const [data, setData] = useState(null) // { entries, total }
  const [error, setError] = useState('')
  const [loadingMore, setLoadingMore] = useState(false)

  useEffect(() => {
    apiFetch('/log').then(setData).catch(err => setError(err.message))
  }, [])

  function loadMore() {
    setLoadingMore(true)
    apiFetch(`/log?offset=${data.entries.length}`)
      .then(d => setData(prev => ({ entries: [...prev.entries, ...d.entries], total: d.total })))
      .catch(err => setError(err.message))
      .finally(() => setLoadingMore(false))
  }

  return (
    <section className="diary" aria-labelledby="diary-title">
      <div className="section-head">
        <div className="section-head-text">
          <h2 className="section-title" id="diary-title">
            Diary {data?.total > 0 && <span className="section-count">{data.total}</span>}
          </h2>
        </div>
      </div>
      {error && <p className="status status--error" role="alert">{error}</p>}
      {!data && !error && <p className="status" aria-live="polite">Loading…</p>}
      {data?.total === 0 && (
        <p className="status shelf-empty">
          No listens logged yet. <strong>Log</strong> a listen with a date from any album and it shows up here. Undated “heard before” entries stay on the album page.
        </p>
      )}
      {data && byMonth(data.entries).map(group => (
        <div className="diary-month" key={group.key}>
          <h3 className="diary-month-title">{group.label}</h3>
          <ol className="diary-list">
            {group.entries.map(e => (
              <li className="diary-item" key={e.id}>
                <span className="diary-day">{Number(e.listenedOn.slice(8, 10))}</span>
                <Cover src={e.album.coverUrl} />
                <div className="diary-text">
                  <p className="result-title">
                    <Link to={`/album/${e.albumId}`}>{e.album.title}</Link>
                    {e.inCollection && <span className="diary-star" aria-label="In your collection"> ★</span>}
                  </p>
                  <p className="result-artist">
                    {e.album.artist}
                    {e.album.year && <span className="diary-year"> · {e.album.year}</span>}
                  </p>
                  {e.note && <p className="diary-note">{e.note}</p>}
                </div>
                {e.rating !== null && <span className="diary-rating">{formatRating(e.rating)}</span>}
              </li>
            ))}
          </ol>
        </div>
      ))}
      {data && data.entries.length < data.total && (
        <p className="see-all">
          <button type="button" className="button" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? 'Loading…' : 'Show older entries'}
          </button>
        </p>
      )}
    </section>
  )
}

export default DiaryPage
