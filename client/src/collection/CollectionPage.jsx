import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { apiFetch } from '../api'
import { browseSearch, filtersOf, readState } from './browse'
import ShelvesView from './ShelvesView'
import BrowseView from './BrowseView'
import MoodMap from './MoodMap'
import Icon from '../icons'
import { DemoCard } from '../demo'

// The views other than Shelves, by ?view=. Both read the same filters.
const VIEWS = [['browse', 'Browse all'], ['map', 'Mood map']]
const viewOf = params => (VIEWS.some(([key]) => key === params.get('view')) ? params.get('view') : 'shelves')

// The Collection: Shelves (default), Browse all or the mood map, one fetch
// for all. Everything below the fetch (shelves, search, filters, groups) runs
// in the browser; the view and its settings live in the URL.
function CollectionPage() {
  const [params, setParams] = useSearchParams()
  const [data, setData] = useState(null) // { albums, scrobblesReady }
  const [error, setError] = useState('')
  const [pileCount, setPileCount] = useState(null)
  const [unratedCount, setUnratedCount] = useState(null)
  const view = viewOf(params)
  const state = useMemo(() => readState(params), [params])

  const load = useCallback(() => apiFetch('/collection')
    .then(d => { setData(d); setError('') })
    .catch(err => setError(err.message)), [])

  useEffect(() => { load() }, [load])

  // The Listened pile and the albums still to rate, for their links. Quiet if they fail.
  useEffect(() => {
    apiFetch('/pile/count').then(d => setPileCount(d.total)).catch(() => {})
    apiFetch('/rate?limit=0').then(d => setUnratedCount(d.toGo + d.skipped)).catch(() => {})
  }, [])

  // The view's settings: typing replaces the history entry, everything else
  // adds one. Built from the latest URL, not this render's.
  const update = useCallback((patch, { replace = false } = {}) => {
    setParams(prev => new URLSearchParams(browseSearch({ ...readState(prev), ...patch }, viewOf(prev) === 'map' ? 'map' : 'browse').slice(1)), { replace })
  }, [setParams])

  // The search box keeps its own text (the URL catches up a moment later, so
  // fast typing never loses letters) and follows the URL when it changes
  // elsewhere: Back, Clear, a link.
  const [q, setQ] = useState(view === 'shelves' ? '' : state.q)
  const sent = useRef(q)
  const urlQ = view === 'shelves' ? '' : state.q
  useEffect(() => {
    if (urlQ !== sent.current) { sent.current = urlQ; setQ(urlQ) }
  }, [urlQ])

  function onSearch(event) {
    const next = event.target.value
    setQ(next)
    sent.current = next
    // Typing on Shelves switches to Browse all (same input, so focus stays).
    update({ q: next }, { replace: view !== 'shelves' })
  }

  const total = data?.albums.length ?? 0
  // Going between Browse all and the map keeps the search and filters.
  const kept = view === 'shelves' ? {} : { q: state.q, shelf: state.shelf, ...filtersOf(state) }

  return (
    <section className="collection" aria-labelledby="collection-title">
      <header className="collection-head">
        <h2 className="section-title" id="collection-title">
          Collection{data && <span className="collection-count"> · {total.toLocaleString()} {total === 1 ? 'album' : 'albums'}</span>}
        </h2>
        <div className="collection-controls">
          <label className="collection-search">
            <span className="visually-hidden">Search the collection</span>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8"
              strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" />
            </svg>
            <input
              type="search"
              placeholder="Search titles, artists, labels, styles…"
              value={q}
              onChange={onSearch}
              maxLength={100}
              autoComplete="off"
            />
          </label>
          <nav className="choices collection-views" aria-label="Collection view">
            <Link to="/" className={`choice${view === 'shelves' ? ' choice--on' : ''}`} aria-current={view === 'shelves' ? 'page' : undefined}>
              Shelves
            </Link>
            {VIEWS.map(([key, name]) => (
              <Link key={key} to={`/${browseSearch(view === key ? {} : kept, key)}`} className={`choice${view === key ? ' choice--on' : ''}`}
                aria-current={view === key ? 'page' : undefined}>
                {name}
              </Link>
            ))}
          </nav>
          {unratedCount > 0 && (
            <Link to="/rate" className="pile-link" title="Albums in your Collection with no rating, most played first">
              Rate your Collection <span className="pile-link-count">{unratedCount.toLocaleString()}</span>
            </Link>
          )}
          {pileCount > 0 && (
            <Link to="/pile" className="pile-link" title="Albums you've played a lot that aren't in your Collection">
              Listened pile <span className="pile-link-count">{pileCount.toLocaleString()}</span>
            </Link>
          )}
        </div>
      </header>

      {error && (
        <p className="status status--error" role="alert">
          {error} <button type="button" className="k-tool k-tool--sm" onClick={load}><Icon name="refresh" size={13} />Try again</button>
        </p>
      )}
      {!data && !error && <p className="status" aria-live="polite">Loading your collection…</p>}
      {data && total === 0 && (
        <p className="status shelf-empty">
          Albums you love go here. Use <strong>Add to collection</strong> on any album; it doesn’t need a log entry.
        </p>
      )}
      {data && total > 0 && view === 'browse' && (
        <BrowseView albums={data.albums} savedShelves={data.savedShelves} state={state} update={update} onReload={load} />
      )}
      {data && total > 0 && view === 'map' && (
        <MoodMap albums={data.albums} savedShelves={data.savedShelves} state={state} update={update} onReload={load} />
      )}
      {data && total > 0 && view === 'shelves' && <DemoCard albums={data.albums} />}
      {data && total > 0 && view === 'shelves' && (
        <ShelvesView albums={data.albums} savedShelves={data.savedShelves} scrobblesReady={data.scrobblesReady} onChanged={load} />
      )}
    </section>
  )
}

export default CollectionPage
