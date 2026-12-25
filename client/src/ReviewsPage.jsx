import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import Cover from './Cover'
import { apiFetch } from './api'
import { formatRating } from './shelf'
import Expandable from './Expandable'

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

// Every dated log entry, newest first (was the Diary). "With notes only"
// keeps the entries that say something.
function ReviewsPage() {
  const [data, setData] = useState(null) // { entries, total }
  const [error, setError] = useState('')
  const [loadingMore, setLoadingMore] = useState(false)
  const [notesOnly, setNotesOnly] = useState(false)
  const query = notesOnly ? '?notes=1' : ''

  useEffect(() => {
    let cancelled = false
    apiFetch(`/log${query}`)
      .then(d => { if (!cancelled) setData(d) })
      .catch(err => { if (!cancelled) setError(err.message) })
    return () => { cancelled = true }
  }, [query])

  function toggleNotes(checked) {
    setData(null)
    setNotesOnly(checked)
  }

  function loadMore() {
    setLoadingMore(true)
    apiFetch(`/log${query}${query ? '&' : '?'}offset=${data.entries.length}`)
      .then(d => setData(prev => ({ entries: [...prev.entries, ...d.entries], total: d.total })))
      .catch(err => setError(err.message))
      .finally(() => setLoadingMore(false))
  }

  return (
    <section className="diary" aria-labelledby="reviews-title">
      <div className="section-head">
        <div className="section-head-text">
          <h2 className="section-title" id="reviews-title">
            Reviews {data?.total > 0 && <span className="section-count">{data.total}</span>}
          </h2>
        </div>
        <label className="check">
          <input type="checkbox" checked={notesOnly} onChange={e => toggleNotes(e.target.checked)} />
          With notes only
        </label>
      </div>
      {error && <p className="status status--error" role="alert">{error}</p>}
      {!data && !error && <p className="status" aria-live="polite">Loading…</p>}
      {data?.total === 0 && notesOnly && (
        <p className="status shelf-empty">No dated entries with a note yet.</p>
      )}
      {data?.total === 0 && !notesOnly && (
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
                  </p>
                  <p className="result-artist">
                    {e.album.artist}
                    {e.album.year && <span className="diary-year"> · {e.album.year}</span>}
                  </p>
                  {e.note && <Expandable text={e.note} id={`review-note-${e.id}`} paraClass="diary-note" wholeIfShort />}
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

export default ReviewsPage
