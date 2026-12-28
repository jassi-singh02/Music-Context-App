import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import ShelfActions from './ShelfActions'
import SourcePicker from './SourcePicker'
import Cover from './Cover'
import { apiFetch } from './api'
import { candidateFacts, sourceLabel } from './shelf'
import Icon from './icons'
import { Facts, StatusPill } from './badges'
import { useDemo } from './demoContext'

const DEBOUNCE_MS = 350

// One search result: [Add] saves it (Queue or Collect); a source picker
// follows a new save.
function CandidateRow({ candidate, onSaved }) {
  const [entry, setEntry] = useState(candidate.shelf ?? null)
  const [pickingSource, setPickingSource] = useState(false)

  function handleChange(updated, { created }) {
    setEntry(updated)
    if (created) setPickingSource(true)
    onSaved()
  }

  return (
    <li className={`result${entry ? ' row-link' : ''}`}>
      <div className="result-row">
        <Cover src={candidate.coverUrl} />
        <div className="result-info">
          <p className="result-title">
            {entry ? <Link className="row-link-target" to={`/album/${entry.album?.id ?? entry.albumId}`}>{candidate.title}</Link> : candidate.title}
          </p>
          <p className="result-artist">{candidate.artist}</p>
          <p className="result-meta badge-line">
            <Facts label="About this release" items={[...candidateFacts(candidate), candidate.source === 'musicbrainz' && 'MusicBrainz']} />
            {entry?.archived && <StatusPill status="archived" small />}
          </p>
        </div>
      </div>
      <ShelfActions
        entry={entry}
        pick={{ source: candidate.source, id: candidate.id }}
        label={candidate.title}
        onChange={handleChange}
      />
      {pickingSource && entry && (
        <SourcePicker
          entry={entry}
          onSaved={updated => { setEntry(updated); setPickingSource(false) }}
          onSkip={() => setPickingSource(false)}
        />
      )}
    </li>
  )
}

// "Add anyway": saves typed artist + title as an unverified album.
function AddAnyway({ query, collapsed: startCollapsed, onSaved }) {
  const [collapsed, setCollapsed] = useState(startCollapsed)
  const [artist, setArtist] = useState('')
  const [title, setTitle] = useState(query)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [entry, setEntry] = useState(null)
  const [queued, setQueued] = useState(true)

  // The submit button pressed says Queue or Collect.
  function handleSubmit(e) {
    e.preventDefault()
    const queue = e.nativeEvent.submitter?.value !== 'collect'
    setQueued(queue)
    setSaving(true)
    setError('')
    apiFetch('/shelf', { method: 'POST', body: { pick: { source: 'manual', artist, title }, ...(queue ? { queued: true } : {}) } })
      .then(result => { setEntry(result.entry); onSaved() })
      .catch(err => setError(err.message))
      .finally(() => setSaving(false))
  }

  if (entry) {
    return (
      <div className="add-anyway">
        <p className="status">
          {queued ? 'Queued' : 'Collected'} <Link to={`/album/${entry.album.id}`}>{entry.album.title}</Link> as unverified.
        </p>
        <SourcePicker entry={entry} onSaved={setEntry} onSkip={() => {}} skipLabel="Skip" />
      </div>
    )
  }

  if (collapsed) {
    return (
      <p className="add-anyway-link">
        <button type="button" className="k-tool" onClick={() => setCollapsed(false)}>
          <Icon name="plus" size={14} />Not finding it? Add it anyway
        </button>
      </p>
    )
  }

  return (
    <form className="add-anyway" onSubmit={handleSubmit}>
      <p className="add-anyway-lead">Not finding it? Add it anyway. It's saved as unverified, with a Spotify search link.</p>
      <div className="field-row">
        <label className="field field--grow">
          <span className="field-label">Artist</span>
          <input className="text-input" required maxLength={200} value={artist} onChange={e => setArtist(e.target.value)} />
        </label>
        <label className="field field--grow">
          <span className="field-label">Album</span>
          <input className="text-input" required maxLength={200} value={title} onChange={e => setTitle(e.target.value)} />
        </label>
      </div>
      {error && <p className="status status--error" role="alert">{error}</p>}
      <div className="form-actions">
        <button type="submit" name="as" value="queue" className="button" disabled={saving}>{saving ? 'Saving…' : 'Add anyway: Queue'}</button>
        <button type="submit" name="as" value="collect" className="button" disabled={saving}>Add anyway: Collect</button>
      </div>
    </form>
  )
}

function RecentlyAdded({ refreshKey }) {
  const [entries, setEntries] = useState([])

  useEffect(() => {
    apiFetch('/shelf/recent').then(setEntries).catch(() => {})
  }, [refreshKey])

  if (entries.length === 0) return null
  return (
    <section className="recent" aria-labelledby="recent-title">
      <p className="eyebrow">Your Collection</p>
      <h2 className="section-title" id="recent-title">Recently added</h2>
      <ul className="recent-list">
        {entries.map(e => (
          <li key={e.id}>
            <Link className="recent-item" to={`/album/${e.album.id}`}>
              <Cover src={e.album.coverUrl} />
              <span className="recent-text">
                <span className="result-title">{e.album.title}</span>
                <span className="result-artist">{e.album.artist}</span>
                <span className="result-meta badge-line">
                  {e.queued && <StatusPill status="queued" small />}
                  {!e.album.verified && <StatusPill status="unverified" small />}
                  <Facts label="About this entry" items={[
                    e.logCount > 0 && `Logged ${e.logCount}×`,
                    e.sourceType !== 'manual' && sourceLabel(e.sourceType),
                  ]} />
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

function AddPage() {
  const demo = useDemo()
  // ?q= prefills the search (the Search link on an unverified rec).
  const [searchParams] = useSearchParams()
  const [query, setQuery] = useState(() => (searchParams.get('q') ?? '').slice(0, 200))
  const [results, setResults] = useState(null) // { query, source, candidates }
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [savedCount, setSavedCount] = useState(0)

  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) return undefined
    const controller = new AbortController()
    const timer = setTimeout(() => {
      setLoading(true)
      setError('')
      apiFetch(`/search?q=${encodeURIComponent(q)}`, { signal: controller.signal })
        .then(data => setResults({ query: q, ...data }))
        .catch(err => { if (err.name !== 'AbortError') setError(err.message) })
        .finally(() => setLoading(false))
    }, DEBOUNCE_MS)
    return () => { clearTimeout(timer); controller.abort() }
  }, [query])

  const showResults = results && query.trim().length >= 2

  return (
    <>
      <section className="add" aria-labelledby="add-title">
        <p className="eyebrow">Add album</p>
        <h2 className="section-title" id="add-title">Find an album</h2>
        <input
          type="search"
          className="text-input search-input"
          placeholder={demo ? 'Try Tame Impala, Björk or Kendrick Lamar' : 'Artist and album, e.g. Mdou Moctar Afrique Victime'}
          aria-label="Search albums"
          value={query}
          onChange={e => setQuery(e.target.value)}
          autoFocus
        />
        {demo && <p className="demo-note">The demo searches the albums it came with. The real app searches Deezer and MusicBrainz.</p>}
        {loading && <p className="status" aria-live="polite">Searching…</p>}
        {error && <p className="status status--error" role="alert">{error}</p>}

        {showResults && (
          <>
            {results.candidates.length > 0 ? (
              <>
                <p className="result-source">
                  {demo ? 'From the demo’s albums' : results.source === 'deezer' ? 'From Deezer' : 'From MusicBrainz (not on Deezer)'} · pick the right one
                </p>
                <ul className="result-list">
                  {results.candidates.map(c => (
                    <CandidateRow key={`${results.query}:${c.source}:${c.id}`} candidate={c} onSaved={() => setSavedCount(n => n + 1)} />
                  ))}
                </ul>
              </>
            ) : (
              !loading && <p className="status">{demo ? 'Not in this demo: ' : 'Nothing on Deezer or MusicBrainz for '}“{results.query}”.</p>
            )}
            {!demo && (
              <AddAnyway
                key={results.query}
                query={results.query}
                collapsed={results.candidates.length > 0}
                onSaved={() => setSavedCount(n => n + 1)}
              />
            )}
          </>
        )}
      </section>
      <RecentlyAdded refreshKey={savedCount} />
    </>
  )
}

export default AddPage
