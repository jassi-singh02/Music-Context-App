import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { apiFetch } from '../api'
import { browseSearch, readState } from './browse'
import ShelvesView from './ShelvesView'
import BrowseView from './BrowseView'
import Icon from '../icons'

// The Collection: Shelves (default) or Browse all, one fetch for both.
// Everything below the fetch (shelves, search, filters, groups) runs in the
// browser; the view and Browse all's settings live in the URL.
function CollectionPage() {
  const [params, setParams] = useSearchParams()
  const [data, setData] = useState(null) // { albums, scrobblesReady }
  const [error, setError] = useState('')
  const [pileCount, setPileCount] = useState(null)
  const view = params.get('view') === 'browse' ? 'browse' : 'shelves'
  const state = useMemo(() => readState(params), [params])

  const load = useCallback(() => apiFetch('/collection')
    .then(d => { setData(d); setError('') })
    .catch(err => setError(err.message)), [])

  useEffect(() => { load() }, [load])

  // The Listened pile's size, for its link. Quiet if it fails.
  useEffect(() => {
    apiFetch('/pile/count').then(d => setPileCount(d.total)).catch(() => {})
  }, [])

  // Browse all's settings: typing replaces the history entry, everything else
  // adds one. Built from the latest URL, not this render's.
  const update = useCallback((patch, { replace = false } = {}) => {
    setParams(prev => new URLSearchParams(browseSearch({ ...readState(prev), ...patch }).slice(1)), { replace })
  }, [setParams])

  // The search box keeps its own text (the URL catches up a moment later, so
  // fast typing never loses letters) and follows the URL when it changes
  // elsewhere: Back, Clear, a link.
  const [q, setQ] = useState(view === 'browse' ? state.q : '')
  const sent = useRef(q)
  const urlQ = view === 'browse' ? state.q : ''
  useEffect(() => {
    if (urlQ !== sent.current) { sent.current = urlQ; setQ(urlQ) }
  }, [urlQ])

  function onSearch(event) {
    const next = event.target.value
    setQ(next)
    sent.current = next
    // Typing on Shelves switches to Browse all (same input, so focus stays).
    update({ q: next }, { replace: view === 'browse' })
  }

  const total = data?.albums.length ?? 0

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
            <Link to={`/${browseSearch()}`} className={`choice${view === 'browse' ? ' choice--on' : ''}`} aria-current={view === 'browse' ? 'page' : undefined}>
              Browse all
            </Link>
          </nav>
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
      {data && total > 0 && (view === 'browse'
        ? <BrowseView albums={data.albums} savedShelves={data.savedShelves} state={state} update={update} onReload={load} />
        : <ShelvesView albums={data.albums} savedShelves={data.savedShelves} scrobblesReady={data.scrobblesReady} onChanged={load} />)}
    </section>
  )
}

export default CollectionPage
