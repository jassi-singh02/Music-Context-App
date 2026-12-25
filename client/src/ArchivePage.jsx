import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import Cover from './Cover'
import { apiFetch } from './api'
import { formatTimestamp } from './shelf'
import Icon from './icons'

function ArchivedRow({ entry, onGone }) {
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState('')

  function act(request) {
    setBusy(true)
    setError('')
    request
      .then(() => onGone(entry.id))
      .catch(err => { setError(err.message); setBusy(false) })
  }

  return (
    <li className="result">
      <div className="result-row">
        <Cover src={entry.album.coverUrl} />
        <div className="result-info">
          <p className="result-title"><Link to={`/album/${entry.album.id}`}>{entry.album.title}</Link></p>
          <p className="result-artist">{entry.album.artist}</p>
          <p className="result-meta">Archived {formatTimestamp(entry.archivedAt)}</p>
        </div>
        <div className="archive-actions">
          {confirming ? (
            <>
              <span className="archive-confirm">Delete it and its log for good? It won’t come back through the Listened pile.</span>
              <button
                type="button"
                className="button button--danger"
                disabled={busy}
                onClick={() => act(apiFetch(`/shelf/${entry.id}`, { method: 'DELETE' }))}
              >
                Delete forever
              </button>
              <button type="button" className="button" disabled={busy} onClick={() => setConfirming(false)}>Keep</button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="button"
                disabled={busy}
                onClick={() => act(apiFetch(`/shelf/${entry.id}/restore`, { method: 'POST' }))}
              >
                <Icon name="archive" size={14} />Restore
              </button>
              <button type="button" className="k-icon k-icon--danger" disabled={busy} onClick={() => setConfirming(true)}
                aria-label={`Delete ${entry.album.title} for good`} title="Delete for good">
                <Icon name="trash" />
              </button>
            </>
          )}
        </div>
      </div>
      {error && <p className="status status--error" role="alert">{error}</p>}
    </li>
  )
}

function DismissedRow({ item, onGone }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function restore() {
    setBusy(true)
    setError('')
    apiFetch(`/pile/dismissals/${item.id}`, { method: 'DELETE' })
      .then(() => onGone(item.id))
      .catch(err => { setError(err.message); setBusy(false) })
  }

  return (
    <li className="dismissed-row">
      <div className="dismissed-text">
        <span className="dismissed-title">{item.title}</span>
        <span className="dismissed-artist">{item.artist}</span>
      </div>
      <span className="dismissed-date">{formatTimestamp(item.dismissedAt)}</span>
      <button type="button" className="button" disabled={busy} onClick={restore}>Restore</button>
      {error && <p className="status status--error" role="alert">{error}</p>}
    </li>
  )
}

// Names dismissed from the Listened pile (or permanently deleted): Restore
// puts one back in the pile, if it still has enough plays.
function DismissedSection() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    apiFetch('/pile/dismissals').then(setData).catch(err => setError(err.message))
  }, [])

  function remove(id) {
    setData(d => ({ items: d.items.filter(i => i.id !== id), total: d.total - 1 }))
  }

  if (error) return <p className="status status--error" role="alert">{error}</p>
  if (!data || data.total === 0) return null
  return (
    <section className="dismissed" aria-labelledby="dismissed-title">
      <h3 className="album-section-title" id="dismissed-title">
        Dismissed from the Listened pile <span className="section-count">{data.total}</span>
      </h3>
      <p className="archive-lead">
        Kept out of the <Link to="/pile">Listened pile</Link> and out of recommendations. Restore puts one back.
      </p>
      <ul className="dismissed-list">
        {data.items.map(item => <DismissedRow key={item.id} item={item} onGone={remove} />)}
      </ul>
      {data.items.length < data.total && <p className="see-all">Showing the {data.items.length} most recent.</p>}
    </section>
  )
}

// Archived albums: restore one as it was, or delete it permanently.
function ArchivePage() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    apiFetch('/shelf/archive').then(setData).catch(err => setError(err.message))
  }, [])

  function remove(id) {
    setData(d => ({ entries: d.entries.filter(e => e.id !== id), total: d.total - 1 }))
  }

  return (
    <section className="collection" aria-labelledby="archive-title">
      <div className="section-head">
        <div className="section-head-text">
          <h2 className="section-title" id="archive-title">
            Archive {data?.total > 0 && <span className="section-count">{data.total}</span>}
          </h2>
        </div>
      </div>
      <p className="archive-lead">
        Archived albums are hidden everywhere, with their ratings, notes and log kept. Restoring brings one back as it was.
      </p>
      {error && <p className="status status--error" role="alert">{error}</p>}
      {!data && !error && <p className="status" aria-live="polite">Loading…</p>}
      {data?.total === 0 && <p className="status shelf-empty">Nothing archived. “Remove from collection” on an album’s page puts it here.</p>}
      {data?.entries.length > 0 && (
        <ul className="result-list">
          {data.entries.map(entry => <ArchivedRow key={entry.id} entry={entry} onGone={remove} />)}
        </ul>
      )}
      {data && data.entries.length < data.total && (
        <p className="see-all">Showing the {data.entries.length} most recent.</p>
      )}
      <DismissedSection />
    </section>
  )
}

export default ArchivePage
