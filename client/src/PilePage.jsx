import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import Cover from './Cover'
import ShelfActions from './ShelfActions'
import { UndoToast } from './RecCard'
import { apiFetch } from './api'
import { findAlbumPath, formatTimestamp } from './shelf'
import Icon from './icons'

const TOAST_MS = 8000 // as long as the recs toast

function PileRow({ item, entry, onAdded, onDismiss, busy }) {
  const albumId = entry?.album?.id ?? entry?.albumId
  return (
    <li className="result pile-row row-link">
      <div className="result-row">
        <Cover src={item.imageUrl} />
        <div className="result-info">
          <p className="result-title">
            <Link className="row-link-target" to={albumId ? `/album/${albumId}` : findAlbumPath(item.artist, item.title)}>{item.title}</Link>
          </p>
          <p className="result-artist">{item.artist}</p>
          <p className="result-meta pile-plays">{item.plays.toLocaleString()} plays</p>
        </div>
        <div className="pile-actions">
          <ShelfActions
            entry={entry ?? null}
            pick={{ source: 'lastfm', artist: item.artist, title: item.title }}
            sourceType="lastfm"
            label={item.title}
            onChange={updated => onAdded(item, updated)}
          />
          {!entry && (
            <button type="button" className="k-icon pile-dismiss" disabled={busy} onClick={() => onDismiss(item)}
              aria-label={`Dismiss ${item.title}`} title="Dismiss: keep it out of the pile and recommendations">
              <Icon name="close" />
            </button>
          )}
        </div>
      </div>
    </li>
  )
}

// The Listened pile: what Last.fm says you've played a lot that isn't in the
// Collection. Add it (Queue or Collect) or Dismiss it for good.
function PilePage() {
  const [data, setData] = useState(null) // { items, total, minPlays, syncedAt }
  const [added, setAdded] = useState({}) // "artist\ttitle" -> shelf entry
  const [error, setError] = useState('')
  const [loadingMore, setLoadingMore] = useState(false)
  const [busyKey, setBusyKey] = useState(null)
  const [toast, setToast] = useState(null) // { text, dismissal, item, index }
  const timer = useRef(null)

  useEffect(() => {
    apiFetch('/pile').then(setData).catch(err => setError(err.message))
    return () => clearTimeout(timer.current)
  }, [])

  const keyOf = item => `${item.artist}\t${item.title}`

  function showToast(next) {
    clearTimeout(timer.current)
    setToast(next)
    if (next) timer.current = setTimeout(() => setToast(null), TOAST_MS)
  }

  function loadMore() {
    setLoadingMore(true)
    // Rows added here have left the pile on the server, so they don't shift the offset.
    const offset = data.items.length - Object.keys(added).length
    apiFetch(`/pile?offset=${offset}`)
      .then(more => setData(d => {
        const seen = new Set(d.items.map(keyOf))
        return { ...more, items: [...d.items, ...more.items.filter(i => !seen.has(keyOf(i)))] }
      }))
      .catch(err => setError(err.message))
      .finally(() => setLoadingMore(false))
  }

  // Added here: it stays in view as a Collection album, and leaves the count.
  function handleAdded(item, entry) {
    if (!added[keyOf(item)]) setData(d => ({ ...d, total: d.total - 1 }))
    setAdded(a => ({ ...a, [keyOf(item)]: entry }))
  }

  function dismiss(item) {
    const key = keyOf(item)
    setBusyKey(key)
    setError('')
    apiFetch('/pile/dismissals', { method: 'POST', body: { artist: item.artist, title: item.title } })
      .then(dismissal => {
        setData(d => {
          const index = d.items.findIndex(i => keyOf(i) === key)
          showToast({ text: `Dismissed ${item.title}`, dismissal, item, index })
          return { ...d, items: d.items.filter(i => keyOf(i) !== key), total: d.total - 1 }
        })
      })
      .catch(err => setError(err.message))
      .finally(() => setBusyKey(null))
  }

  function undo() {
    const { dismissal, item, index } = toast
    showToast(null)
    apiFetch(`/pile/dismissals/${dismissal.id}`, { method: 'DELETE' })
      .then(() => setData(d => {
        const items = [...d.items]
        items.splice(Math.min(index, items.length), 0, item)
        return { ...d, items, total: d.total + 1 }
      }))
      .catch(err => setError(err.message))
  }

  // Not loaded yet: the total (which no longer counts rows added here) minus the rows still in the pile.
  const remaining = data ? data.total - (data.items.length - Object.keys(added).length) : 0

  return (
    <section className="collection pile" aria-labelledby="pile-title">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link to="/">Collection</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Listened pile</span>
      </nav>
      <header className="collection-head">
        <h2 className="section-title" id="pile-title">
          Listened pile{data && <span className="collection-count"> · {data.total.toLocaleString()}</span>}
        </h2>
      </header>
      {data && (
        <p className="archive-lead">
          Albums Last.fm says you’ve played {data.minPlays}+ times that aren’t in your Collection, most played first.
          Add the ones you want to keep; dismiss the rest and they won’t come back.
          {data.syncedAt && <span className="pile-synced"> Last.fm synced {formatTimestamp(data.syncedAt)}.</span>}
        </p>
      )}
      {error && <p className="status status--error" role="alert">{error}</p>}
      {!data && !error && <p className="status" aria-live="polite">Loading…</p>}
      {data?.total === 0 && data.items.length === 0 && (
        <p className="status shelf-empty">
          The pile is empty: everything you’ve played {data.minPlays}+ times is in your Collection or dismissed.
        </p>
      )}
      {data?.items.length > 0 && (
        <ol className="result-list pile-list">
          {data.items.map(item => (
            <PileRow
              key={keyOf(item)}
              item={item}
              entry={added[keyOf(item)]}
              busy={busyKey === keyOf(item)}
              onAdded={handleAdded}
              onDismiss={dismiss}
            />
          ))}
        </ol>
      )}
      {data && remaining > 0 && (
        <p className="see-all">
          <button type="button" className="button" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? 'Loading…' : `Show more (${remaining.toLocaleString()} left)`}
          </button>
        </p>
      )}
      <UndoToast toast={toast} onUndo={undo} />
    </section>
  )
}

export default PilePage
