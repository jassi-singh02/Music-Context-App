import { useEffect, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router'
import EntryRow from './EntryRow'
import FavoritesGrid from './FavoritesGrid'
import { apiFetch } from './api'
import { COLLECTION_VIEWS } from './shelf'

const PAGE = 100

// "See all" for one Collection list, 100 at a time.
function ShelfList({ v }) {
  const [data, setData] = useState(null) // { entries, total }
  const [error, setError] = useState('')
  const [loadingMore, setLoadingMore] = useState(false)
  const [version, setVersion] = useState(0)

  function load() {
    return apiFetch(`/shelf/list?view=${v.view}`)
      .then(d => { setData(d); setVersion(n => n + 1) })
      .catch(err => setError(err.message))
  }

  function loadMore() {
    setLoadingMore(true)
    apiFetch(`/shelf/list?view=${v.view}&offset=${data.entries.length}`)
      .then(d => setData(prev => ({ entries: [...prev.entries, ...d.entries], total: d.total })))
      .catch(err => setError(err.message))
      .finally(() => setLoadingMore(false))
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="collection">
      <p className="breadcrumb"><Link to="/">← Collection</Link></p>
      <section className="shelf-section" aria-labelledby="list-title">
        <div className="section-head">
          <div className="section-head-text">
            <h2 className="section-title" id="list-title">
              {v.title} {data?.total > 0 && <span className="section-count">{data.total}</span>}
            </h2>
          </div>
        </div>
        {error && <p className="status status--error" role="alert">{error}</p>}
        {!data && !error && <p className="status" aria-live="polite">Loading…</p>}
        {data && data.total === 0 && <p className="status shelf-empty">Nothing here yet.</p>}
        {data && data.total > 0 && (v.view === 'favorites' ? (
          <FavoritesGrid key={`${version}-${data.entries.length}`} entries={data.entries} total={data.total} onStale={load} />
        ) : (
          <ul className="result-list">
            {data.entries.map(entry => <EntryRow key={entry.id} entry={entry} view={v.view} onChanged={load} />)}
          </ul>
        ))}
        {data && data.entries.length < data.total && (
          <p className="see-all">
            <button type="button" className="button" onClick={loadMore} disabled={loadingMore}>
              {loadingMore ? 'Loading…' : `Show ${Math.min(PAGE, data.total - data.entries.length)} more`}
            </button>
          </p>
        )}
      </section>
    </div>
  )
}

// Keyed by list, so switching lists starts fresh.
function ShelfListPage() {
  const { slug } = useParams()
  const v = COLLECTION_VIEWS.find(x => x.slug === slug)
  if (!v) return <Navigate to="/" replace />
  return <ShelfList key={v.slug} v={v} />
}

export default ShelfListPage
