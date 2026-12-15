import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import EntryRow from './EntryRow'
import FavoritesGrid from './FavoritesGrid'
import { apiFetch } from './api'
import { COLLECTION_VIEWS } from './shelf'

const EMPTY = {
  favorites: 'Star an album to pin it here. Favorites keep the order you give them.',
  to_listen: 'Nothing queued. Add an album, or mark one To Listen from search.',
  deep_dive: 'Flag an album Deep dive when it deserves more than one pass.',
  done: 'Albums you mark Done land here, newest first. Favorites live up top instead.',
}

function SectionHead({ v, total }) {
  return (
    <div className="section-head">
      <div className="section-head-text">
        <h2 className="section-title" id={`${v.slug}-title`}>
          {v.title} {total > 0 && <span className="section-count">{total}</span>}
        </h2>
      </div>
    </div>
  )
}

function SeeAll({ v, shown, total }) {
  if (total <= shown) return null
  return (
    <p className="see-all">
      <Link to={`/collection/${v.slug}`}>See all {total} →</Link>
    </p>
  )
}

// The Shelf's Collection tab: favorites grid, then To Listen, Deep Dive, Done.
function CollectionPage() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0) // remounts the grid after a reload

  function load() {
    return apiFetch('/shelf/collection')
      .then(d => { setData(d); setVersion(n => n + 1) })
      .catch(err => setError(err.message))
  }

  useEffect(() => { load() }, [])

  if (error) return <p className="status status--error" role="alert">{error}</p>
  if (!data) return <p className="status" aria-live="polite">Loading…</p>

  const isEmpty = COLLECTION_VIEWS.every(v => data[v.key].total === 0)

  return (
    <div className="collection">
      {isEmpty && (
        <p className="collection-welcome">
          Your shelf is empty. <Link to="/add">Add an album</Link>, or save something from <Link to="/listening">Listening</Link>.
        </p>
      )}
      {COLLECTION_VIEWS.map(v => {
        const { entries, total } = data[v.key]
        return (
          <section className="shelf-section" aria-labelledby={`${v.slug}-title`} key={v.slug}>
            <SectionHead v={v} total={total} />
            {total === 0 ? (
              <p className="status shelf-empty">{EMPTY[v.view]}</p>
            ) : v.view === 'favorites' ? (
              <FavoritesGrid key={version} entries={entries} total={total} onStale={load} />
            ) : (
              <ul className="result-list">
                {entries.map(entry => <EntryRow key={entry.id} entry={entry} view={v.view} onChanged={load} />)}
              </ul>
            )}
            <SeeAll v={v} shown={entries.length} total={total} />
          </section>
        )
      })}
    </div>
  )
}

export default CollectionPage
