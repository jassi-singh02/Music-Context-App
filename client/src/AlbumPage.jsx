import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import ShelfActions from './ShelfActions'
import LogForm from './LogForm'
import SourcePicker from './SourcePicker'
import Cover from './Cover'
import MatchPanel from './MatchPanel'
import PlaysPanel from './PlaysPanel'
import { apiFetch } from './api'
import { countryName, formatDate, formatPlays, formatRating, formatTimestamp, sourceLabel } from './shelf'

function formatDuration(seconds) {
  if (!seconds) return ''
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

// Dated entries newest first, then undated ones under "Heard before".
// onChange({ autoArchived }) after an edit or delete.
function LogTimeline({ log, onChange }) {
  const [error, setError] = useState('')

  if (log.length === 0) return <p className="status">No listens logged yet.</p>

  const dated = log.filter(item => item.listenedOn)
  const undated = log.filter(item => !item.listenedOn)
  return (
    <>
      {error && <p className="status status--error" role="alert">{error}</p>}
      {dated.length > 0 && <TimelineList items={dated} onChange={onChange} onError={setError} />}
      {undated.length > 0 && (
        <>
          <h4 className="timeline-group">Heard before</h4>
          <TimelineList items={undated} onChange={onChange} onError={setError} />
        </>
      )}
    </>
  )
}

function TimelineList({ items, onChange, onError }) {
  const [editingId, setEditingId] = useState(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)

  return (
    <ol className="timeline">
        {items.map(item => (
          <li key={item.id} className="timeline-item">
            {editingId === item.id ? (
              <LogForm
                initial={item}
                submitLabel="Save changes"
                onCancel={() => setEditingId(null)}
                onSubmit={fields =>
                  apiFetch(`/log/${item.id}`, { method: 'PATCH', body: fields }).then(() => {
                    setEditingId(null)
                    onChange({})
                  })
                }
              />
            ) : (
              <>
                <div className="timeline-head">
                  <span className="timeline-date">
                    {item.listenedOn ? formatDate(item.listenedOn) : 'No date'}
                  </span>
                  {item.rating !== null && <span className="timeline-rating">{formatRating(item.rating)}</span>}
                  <span className="timeline-tools">
                    <button type="button" className="link-button" onClick={() => setEditingId(item.id)}>Edit</button>
                    {confirmDeleteId === item.id ? (
                      <>
                        <button
                          type="button"
                          className="link-button link-button--danger"
                          onClick={() =>
                            apiFetch(`/log/${item.id}`, { method: 'DELETE' })
                              .then(result => { setConfirmDeleteId(null); onChange(result) })
                              .catch(err => onError(err.message))
                          }
                        >
                          Delete this entry
                        </button>
                        <button type="button" className="link-button" onClick={() => setConfirmDeleteId(null)}>Keep</button>
                      </>
                    ) : (
                      <button type="button" className="link-button" onClick={() => setConfirmDeleteId(item.id)}>Delete</button>
                    )}
                  </span>
                </div>
                {item.note && <p className="timeline-note">{item.note}</p>}
              </>
            )}
          </li>
        ))}
    </ol>
  )
}

function ContextPanel({ album }) {
  const [state, setState] = useState({ status: 'idle' })

  function load() {
    setState({ status: 'loading' })
    apiFetch(`/context?artist=${encodeURIComponent(album.artist)}&album=${encodeURIComponent(album.title)}`)
      .then(data => setState({ status: 'done', text: data.context }))
      .catch(err => setState({ status: 'error', error: err.message }))
  }

  return (
    <section className="album-section" aria-labelledby="context-title">
      <h3 className="album-section-title" id="context-title">Context</h3>
      {state.status === 'idle' && (
        <button type="button" className="link-button" onClick={load}>Show AI context</button>
      )}
      {state.status === 'loading' && <p className="status" aria-live="polite">Writing context…</p>}
      {state.status === 'error' && (
        <p className="status status--error" role="alert">
          {state.error} <button type="button" className="link-button" onClick={load}>Try again</button>
        </p>
      )}
      {state.status === 'done' && <p className="notes-prose">{state.text}</p>}
    </section>
  )
}

function AlbumPage() {
  const { id } = useParams()
  const [data, setData] = useState(null) // { entry, log }
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [logOpen, setLogOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const [editingSource, setEditingSource] = useState(false)
  const [confirmArchive, setConfirmArchive] = useState(false)

  function load() {
    return apiFetch(`/shelf/${encodeURIComponent(id)}`)
      .then(setData)
      .catch(err => setError(err.message))
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  if (error) return <p className="status status--error" role="alert">{error}</p>
  if (!data) return <p className="status" aria-live="polite">Loading…</p>

  const { entry, log } = data
  const { album } = entry
  const archived = Boolean(entry.archivedAt)

  function handleChange(updated, { autoArchived }) {
    setData(d => ({ ...d, entry: updated }))
    setNotice(autoArchived ? 'Moved to the Archive: it isn’t queued, in your collection, or listened.' : '')
  }

  function openLog() {
    setLogOpen(true)
    document.getElementById('log-title')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  // After a log edit or delete: reload, and say so if the album left everything.
  function handleLogChange(result = {}) {
    setNotice(result.autoArchived ? 'That was the last listen, so the album moved to the Archive.' : '')
    return load()
  }

  function handleArchive() {
    setBusy(true)
    apiFetch(`/shelf/${entry.id}/archive`, { method: 'POST' })
      .then(updated => { setData(d => ({ ...d, entry: updated })); setConfirmArchive(false) })
      .catch(err => setError(err.message))
      .finally(() => setBusy(false))
  }

  function handleRestore() {
    setBusy(true)
    apiFetch(`/shelf/${entry.id}/restore`, { method: 'POST' })
      .then(updated => { setData(d => ({ ...d, entry: updated })); setNotice('') })
      .catch(err => setError(err.message))
      .finally(() => setBusy(false))
  }

  const stats = [
    entry.queued && `Queued ${formatTimestamp(entry.queuedAt)}`,
    entry.inCollection && '★ In your collection',
    formatPlays(entry),
    entry.logCount > 0 && `Logged ${entry.logCount}×`,
    entry.lastListenedOn && `last listened ${formatDate(entry.lastListenedOn)}`,
  ].filter(Boolean)
  const facts = [album.year, countryName(album.country)].filter(Boolean)

  return (
    <article className="album-page">
      <p className="breadcrumb"><Link to="/">← Collection</Link></p>

      {archived && (
        <div className="archived-banner" role="status">
          {notice && <>{notice} </>}
          This album is archived: hidden from every list, with everything kept. <Link to="/archive">Archive</Link>
          <button type="button" className="button" onClick={handleRestore} disabled={busy}>Restore</button>
        </div>
      )}

      <header className="album-header">
        <Cover src={album.coverUrl} size="large" />
        <div className="album-header-text">
          <h2 className="album-page-title">{album.title}</h2>
          <p className="album-page-artist">{album.artist}</p>
          {album.performers && <p className="album-page-performers">{album.performers}</p>}
          <p className="album-page-facts">
            {facts.join(' · ')}
            {album.verified
              ? <span className="badge">verified</span>
              : <span className="badge badge--unverified">unverified</span>}
          </p>
          {entry.currentRating !== null && (
            <p className="album-page-rating">
              <span className="rating-big">{formatRating(entry.currentRating)}</span>
              <span className="rating-scale">/ 10 · latest rating</span>
            </p>
          )}
          {stats.length > 0 && <p className="album-page-stats">{stats.join(' · ')}</p>}
          <a className="spotify-link" href={album.spotifyUrl} target="_blank" rel="noreferrer">Open in Spotify ↗</a>
        </div>
      </header>

      {!archived && (
        <ShelfActions key={entry.id} entry={entry} label={album.title} onChange={handleChange} onLog={openLog} />
      )}

      {!album.verified && !archived && <MatchPanel key={entry.id} entry={entry} onMatched={setData} />}

      <section className="album-section" aria-labelledby="source-title">
        <h3 className="album-section-title" id="source-title">Source</h3>
        {editingSource ? (
          <SourcePicker
            entry={entry}
            skipLabel="Cancel"
            onSaved={updated => { setData(d => ({ ...d, entry: updated })); setEditingSource(false) }}
            onSkip={() => setEditingSource(false)}
          />
        ) : (
          <p className="source-line">
            {sourceLabel(entry.sourceType)}
            {entry.sourceDetail && ` · ${entry.sourceDetail}`}
            {entry.captureNote && <span className="capture-note"> “{entry.captureNote}”</span>}
            <button type="button" className="link-button" onClick={() => setEditingSource(true)}>Edit</button>
          </p>
        )}
      </section>

      <PlaysPanel key={`plays-${entry.id}`} entry={entry} onEntry={updated => setData(d => ({ ...d, entry: updated }))} />

      <section className="album-section" aria-labelledby="log-title">
        <div className="album-section-head">
          <h3 className="album-section-title" id="log-title">Listening log</h3>
          {!logOpen && (
            <button type="button" className="button" onClick={openLog}>
              {log.length > 0 ? 'Add new thoughts' : 'Log a listen'}
            </button>
          )}
        </div>
        {logOpen && (
          <LogForm
            title={log.length > 0 ? 'New entry (earlier ones stay)' : null}
            submitLabel="Log it"
            queued={entry.queued}
            onCancel={() => setLogOpen(false)}
            onSubmit={(fields, { keepInQueue }) =>
              apiFetch(`/shelf/${entry.id}/log`, { method: 'POST', body: { ...fields, keepInQueue } }).then(() => {
                setLogOpen(false)
                return load()
              })
            }
          />
        )}
        <LogTimeline log={log} onChange={handleLogChange} />
      </section>

      {album.tracklist?.length > 0 && (
        <section className="album-section" aria-labelledby="tracks-title">
          <h3 className="album-section-title" id="tracks-title">Tracklist</h3>
          <ol className="tracklist">
            {album.tracklist.map(t => (
              <li key={t.position}>
                <span className="track-pos">{t.position}</span>
                <span className="track-title">{t.title}</span>
                <span className="track-dur">{formatDuration(t.duration)}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      <ContextPanel album={album} />

      {!archived && (
        <section className="album-section album-section--quiet">
          {confirmArchive ? (
            <p className="status">
              Archive this album? It disappears from every list; ratings, notes and log stay, and you can restore it.{' '}
              <button type="button" className="link-button link-button--danger" onClick={handleArchive} disabled={busy}>Archive</button>{' '}
              <button type="button" className="link-button" onClick={() => setConfirmArchive(false)}>Cancel</button>
            </p>
          ) : (
            <button type="button" className="link-button" onClick={() => setConfirmArchive(true)}>Archive album</button>
          )}
        </section>
      )}
    </article>
  )
}

export default AlbumPage
