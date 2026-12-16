import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import CollectionGrid from './CollectionGrid'
import EntryRow from './EntryRow'
import SyncStatus from './SyncStatus'
import { apiFetch } from './api'
import { TAG_LABELS } from './shelf'

const PAGE = 100

// The three shelf views. The first sort is each view's default.
const LISTS = {
  collection: {
    title: 'Collection',
    sorts: [['order', 'Your order'], ['rating', 'Highest rated'], ['logged', 'Most logged'], ['plays', 'Most played']],
    empty: <>Albums you love, in the order you choose. Use <strong>Add to collection</strong> on any album; it doesn't need a log entry.</>,
  },
  queue: {
    title: 'Queue',
    sorts: [['newest', 'Newest first'], ['oldest', 'Oldest first']],
    tags: true,
    empty: <>Nothing queued. <Link to="/add">Find an album</Link> and press <strong>+ Queue</strong>.</>,
  },
  listened: {
    title: 'Listened',
    sorts: [['latest', 'Latest listen'], ['rating', 'Highest rated'], ['logged', 'Most logged'], ['plays', 'Most played']],
    empty: <>Albums you've logged, or played all the way through on Last.fm, show up here. <strong>Log</strong> a listen from any album.</>,
    plays: true,
  },
}

function Choices({ label, options, value, onChange }) {
  return (
    <div className="choices" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          className={`choice${value === v ? ' choice--on' : ''}`}
          aria-pressed={value === v}
          onClick={() => onChange(v)}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

// One shelf view: header with sort (and tag filter for the queue), then a grid
// (collection) or rows. `limit` caps it for the home page, with a See all link.
function ListPage({ view, limit, seeAllTo, headingLevel = 'h2' }) {
  const spec = LISTS[view]
  const [sort, setSort] = useState(spec.sorts[0][0])
  const [tag, setTag] = useState('all')
  const [data, setData] = useState(null) // { entries, total, key }
  const [error, setError] = useState('')
  const [loadingMore, setLoadingMore] = useState(false)
  const [version, setVersion] = useState(0)

  const pageSize = limit ?? PAGE
  const query = `view=${view}&sort=${sort}${tag !== 'all' ? `&tag=${tag}` : ''}`

  function load() {
    return apiFetch(`/shelf/list?${query}&limit=${pageSize}`)
      .then(d => { setData(d); setVersion(n => n + 1) })
      .catch(err => setError(err.message))
  }

  function loadMore() {
    setLoadingMore(true)
    apiFetch(`/shelf/list?${query}&limit=${PAGE}&offset=${data.entries.length}`)
      .then(d => setData(prev => ({ entries: [...prev.entries, ...d.entries], total: d.total })))
      .catch(err => setError(err.message))
      .finally(() => setLoadingMore(false))
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query])

  const Heading = headingLevel
  const filtered = tag !== 'all'

  return (
    <section className="shelf-section" aria-labelledby={`${view}-title`}>
      <div className="section-head section-head--controls">
        <div className="section-head-text">
          <Heading className="section-title" id={`${view}-title`}>
            {spec.title} {data?.total > 0 && <span className="section-count">{data.total}</span>}
          </Heading>
        </div>
        <div className="view-controls">
          {spec.tags && (
            <Choices
              label="Show"
              options={[['all', 'All'], ['new', TAG_LABELS.new], ['revisit', TAG_LABELS.revisit]]}
              value={tag}
              onChange={setTag}
            />
          )}
          <Choices label="Sort" options={spec.sorts} value={sort} onChange={setSort} />
        </div>
      </div>
      {error && <p className="status status--error" role="alert">{error}</p>}
      {!data && !error && <p className="status" aria-live="polite">Loading…</p>}
      {data?.total === 0 && (
        <p className="status shelf-empty">{filtered ? 'Nothing with this tag.' : spec.empty}</p>
      )}
      {data?.total > 0 && (view === 'collection' ? (
        <CollectionGrid
          key={`${version}-${data.entries.length}`}
          entries={data.entries}
          total={data.total}
          reorderable={sort === 'order'}
          onStale={load}
        />
      ) : (
        <ul className="result-list">
          {data.entries.map(entry => <EntryRow key={entry.id} entry={entry} view={view} onChanged={load} />)}
        </ul>
      ))}
      {data && data.entries.length < data.total && (seeAllTo ? (
        <p className="see-all"><Link to={seeAllTo}>See all {data.total} →</Link></p>
      ) : (
        <p className="see-all">
          <button type="button" className="button" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? 'Loading…' : `Show ${Math.min(PAGE, data.total - data.entries.length)} more`}
          </button>
        </p>
      ))}
      {spec.plays && !seeAllTo && <SyncStatus onSynced={load} />}
    </section>
  )
}

export default ListPage
