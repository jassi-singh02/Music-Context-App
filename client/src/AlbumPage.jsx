import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import ShelfActions from './ShelfActions'
import LogForm from './LogForm'
import SourcePicker from './SourcePicker'
import Cover from './Cover'
import TagBox from './TagBox'
import { addTagToEntry, removeTagFromEntry } from './tags'
import MatchPanel from './MatchPanel'
import PlaysPanel from './PlaysPanel'
import RecsPanel from './RecsPanel'
import WriteupsPanel, { ReviewsPanel } from './WriteupsPanel'
import { TabList, TabPanel } from './Tabs'
import { apiFetch } from './api'
import { countryName, formatDate, formatPlays, formatRating, formatTimestamp, sourceLabel } from './shelf'

function formatDuration(seconds) {
  if (!seconds) return ''
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

// Dated entries newest first, then undated ones under "Heard before".
// onChange() after an edit or delete.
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
                              .then(() => { setConfirmDeleteId(null); onChange() })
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

// The Listening log tab shows only for albums in the Collection (or archived
// ones, whose log is kept).
const TABS = [
  { id: 'album', label: 'Album' },
  { id: 'log', label: 'Listening log', needsEntry: true },
  { id: 'reviews', label: 'Reviews' },
  { id: 'context', label: 'Context' },
  { id: 'recs', label: 'Recommendations' },
]

// Your scrobbles per track, as a column after the duration: a count and a
// slim bar scaled to the album's most-played track. Shown once the scrobble
// history has loaded and at least one track matches.
function TrackPlays({ plays, max, top }) {
  const { plays: n, lastPlayedAt } = plays
  const title = n > 0
    ? `${n} ${n === 1 ? 'play' : 'plays'}${lastPlayedAt ? ` · last played ${formatTimestamp(lastPlayedAt)}` : ''}`
    : 'Not played'
  return (
    <span className={`track-plays${n === 0 ? ' track-plays--none' : ''}${top ? ' track-plays--top' : ''}`} title={title}>
      <span className="track-bar" aria-hidden="true">
        {n > 0 && <span className="track-bar-fill" style={{ width: `${Math.max(8, Math.round((n / max) * 100))}%` }} />}
      </span>
      <span className="track-count">
        <span aria-hidden="true">{n > 0 ? n.toLocaleString() : '–'}</span>
        <span className="visually-hidden">{title}</span>
      </span>
    </span>
  )
}

function Tracklist({ tracks, trackPlays }) {
  const counts = trackPlays?.ready ? trackPlays.tracks : null
  const max = counts ? Math.max(0, ...counts.map(c => c.plays)) : 0
  const showPlays = max > 0
  const heard = showPlays ? counts.filter(c => c.plays > 0).length : 0
  return (
    <section className="album-section" aria-labelledby="tracks-title">
      <div className="album-section-head tracklist-head">
        <h3 className="album-section-title" id="tracks-title">Tracklist</h3>
        {showPlays && (
          <p className="tracklist-heard">Heard {heard} of {tracks.length} · from your scrobbles</p>
        )}
      </div>
      <ol className={`tracklist${showPlays ? ' tracklist--plays' : ''}`}>
        {showPlays && (
          <li className="tracklist-columns" aria-hidden="true">
            <span /><span /><span>Time</span><span>Plays</span>
          </li>
        )}
        {tracks.map((t, i) => (
          <li key={t.position}>
            <span className="track-pos">{t.position}</span>
            <span className="track-title">{t.title}</span>
            <span className="track-dur">{formatDuration(t.duration)}</span>
            {showPlays && <TrackPlays plays={counts[i]} max={max} top={counts[i].plays === max} />}
          </li>
        ))}
      </ol>
    </section>
  )
}

// Any album the app knows, by album id: on your shelf or not.
function AlbumPage({ id }) {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const [data, setData] = useState(null) // { album, entry | null, log, tags, facts: { genres, scene, isClassical } }
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [logOpen, setLogOpen] = useState(false)
  const [editingSource, setEditingSource] = useState(false)
  const [confirmArchive, setConfirmArchive] = useState(false)
  // Requested as soon as the page opens, so the Context and Reviews tabs are ready when you get there.
  const [writeups, setWriteups] = useState({ status: 'loading' })

  const tab = TABS.some(t => t.id === searchParams.get('tab')) ? searchParams.get('tab') : 'album'

  function load() {
    return apiFetch(`/albums/${encodeURIComponent(id)}`)
      .then(setData)
      .catch(err => setError(err.status === 404 ? 'This album isn’t in the app. Old links used shelf numbers; find it from the Collection.' : err.message))
  }

  useEffect(() => {
    load()
    let cancelled = false
    apiFetch(`/albums/${encodeURIComponent(id)}/writeups`)
      .then(result => { if (!cancelled) setWriteups({ status: 'done', data: result.writeups }) })
      .catch(err => { if (!cancelled) setWriteups({ status: 'error', error: err.message }) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  if (error) return <p className="status status--error" role="alert">{error}</p>
  if (!data) return <p className="status" aria-live="polite">Loading…</p>

  const { album, entry, log } = data
  // Fresh writeups win over the facts that came with the page (the first visit has none yet).
  const genres = writeups.data?.genres ?? data.facts?.genres ?? []
  const archived = Boolean(entry?.archivedAt)
  const setEntry = updated => setData(d => ({ ...d, entry: updated }))
  // Personal tags save at once (no Undo: adding one back is a click).
  const setTags = tags => setData(d => ({ ...d, tags }))
  const tabs = TABS.filter(t => !t.needsEntry || entry)
  // ?tab=log on an album that isn't in the Collection falls back to Album.
  const shownTab = tabs.some(t => t.id === tab) ? tab : 'album'

  function selectTab(next) {
    setSearchParams(next === 'album' ? {} : { tab: next }, { replace: true })
  }

  function handleChange(updated, { created, logged }) {
    if (created || !entry || logged) {
      load()
    } else {
      setEntry(updated)
    }
  }

  function openLog() {
    if (tab !== 'log') selectTab('log')
    setLogOpen(true)
    requestAnimationFrame(() => document.getElementById('log-title')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  // After a log edit or delete.
  function handleLogChange() {
    return load()
  }

  // A fixed match points the entry at another album: follow it.
  function handleMatched(result) {
    navigate(`/album/${result.entry.album.id}${tab === 'album' ? '' : `?tab=${tab}`}`, { replace: true })
  }

  function handleArchive() {
    setBusy(true)
    apiFetch(`/shelf/${entry.id}/archive`, { method: 'POST' })
      .then(updated => { setEntry(updated); setConfirmArchive(false) })
      .catch(err => setError(err.message))
      .finally(() => setBusy(false))
  }

  function handleRestore() {
    setBusy(true)
    apiFetch(`/shelf/${entry.id}/restore`, { method: 'POST' })
      .then(updated => setEntry(updated))
      .catch(err => setError(err.message))
      .finally(() => setBusy(false))
  }

  // Plays come with the album, so they show for albums off the shelf too.
  const stats = [
    entry?.queued && `Queued ${formatTimestamp(entry.queuedAt)}`,
    entry && !archived && 'In your Collection',
    formatPlays(album),
    entry?.logCount > 0 && `Logged ${entry.logCount}×`,
    entry?.lastListenedOn && `last listened ${formatDate(entry.lastListenedOn)}`,
  ].filter(Boolean)
  const facts = [album.year, countryName(album.country)].filter(Boolean)

  return (
    <article className="album-page">
      <p className="breadcrumb"><Link to="/">← Collection</Link></p>

      {archived && (
        <div className="archived-banner" role="status">
          Removed from your Collection: hidden from every list, with everything kept. <Link to="/archive">Archive</Link>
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
          {genres.length > 0 && (
            <ul className="chips chips--header" aria-label="Genres">
              {genres.map(g => <li key={g} className="chip">{g}</li>)}
            </ul>
          )}
          {entry && !archived && (
            <TagBox
              key={entry.id}
              tags={data.tags || []}
              label="Your tags"
              onAdd={tag => addTagToEntry(entry.id, tag.name).then(setTags)}
              onRemove={tag => removeTagFromEntry(entry.id, tag.id).then(setTags)}
            />
          )}
          {entry?.currentRating != null && (
            <p className="album-page-rating">
              <span className="rating-big">{formatRating(entry.currentRating)}</span>
              <span className="rating-scale">/ 10 · latest rating</span>
            </p>
          )}
          {stats.length > 0 && <p className="album-page-stats">{stats.join(' · ')}</p>}
          {album.spotifyUrl && (
            <a className="spotify-link" href={album.spotifyUrl} target="_blank" rel="noreferrer">Open in Spotify ↗</a>
          )}
        </div>
      </header>

      {!archived && (
        <ShelfActions
          key={entry?.id ?? `album-${album.id}`}
          entry={entry}
          pick={entry ? undefined : { source: 'album', id: album.id }}
          label={album.title}
          onChange={handleChange}
          onLog={entry ? openLog : undefined}
        />
      )}
      {!entry && <p className="shelf-note">Not in your Collection yet.</p>}

      <TabList tabs={tabs} current={shownTab} onSelect={selectTab} label="Album sections" />

      {tab === 'log' && entry && (
        <TabPanel id="log">
          <section className="album-section album-section--first" aria-labelledby="log-title">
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
        </TabPanel>
      )}

      {shownTab === 'album' && (
        <TabPanel id="album">
          {entry && !album.verified && !archived && <MatchPanel key={entry.id} entry={entry} onMatched={handleMatched} />}

          {entry && <PlaysPanel key={`plays-${entry.id}`} entry={entry} onEntry={() => load()} />}

          {album.tracklist?.length > 0 && <Tracklist tracks={album.tracklist} trackPlays={data.trackPlays} />}

          {entry && (
            <section className="album-section" aria-labelledby="source-title">
              <h3 className="album-section-title" id="source-title">Source</h3>
              {editingSource ? (
                <SourcePicker
                  entry={entry}
                  skipLabel="Cancel"
                  onSaved={updated => { setEntry(updated); setEditingSource(false) }}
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
          )}

          {entry && !archived && (
            <section className="album-section album-section--quiet">
              {confirmArchive ? (
                <p className="status">
                  Remove this album from your Collection? It goes to the Archive: ratings, notes and log stay, and you can restore it.{' '}
                  <button type="button" className="link-button link-button--danger" onClick={handleArchive} disabled={busy}>Remove</button>{' '}
                  <button type="button" className="link-button" onClick={() => setConfirmArchive(false)}>Cancel</button>
                </p>
              ) : (
                <button type="button" className="link-button link-button--quiet" onClick={() => setConfirmArchive(true)}>Remove from collection</button>
              )}
            </section>
          )}
        </TabPanel>
      )}

      {tab === 'reviews' && (
        <TabPanel id="reviews">
          <ReviewsPanel album={album} state={writeups} />
        </TabPanel>
      )}

      {tab === 'context' && (
        <TabPanel id="context">
          <WriteupsPanel album={album} state={writeups} />
        </TabPanel>
      )}

      {tab === 'recs' && (
        <TabPanel id="recs">
          <RecsPanel key={album.id} album={album} />
        </TabPanel>
      )}
    </article>
  )
}

// Keyed by id, so another album starts from a clean page.
function AlbumRoute() {
  const { id } = useParams()
  return <AlbumPage key={id} id={id} />
}

export default AlbumRoute
