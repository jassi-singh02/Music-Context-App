import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import ActionRow from './ActionRow'
import SourcePicker from './SourcePicker'
import Cover from './Cover'
import { apiFetch } from './api'
import { runAction, sourceLabel } from './shelf'

const DEBOUNCE_MS = 350

function candidateMeta(c) {
  const parts = []
  if (c.year) parts.push(c.year)
  if (c.recordType) parts.push(c.recordType.toLowerCase() === 'album' ? 'Album' : c.recordType)
  if (c.trackCount) parts.push(`${c.trackCount} tracks`)
  return parts.join(' · ')
}

// One search result: the action row saves it; a source picker follows a new save.
function CandidateRow({ candidate, onSaved }) {
  const [entry, setEntry] = useState(candidate.shelf ? { id: candidate.shelf.entryId, ...candidate.shelf } : null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [pickingSource, setPickingSource] = useState(false)

  function handleAction(action) {
    setBusy(true)
    setError('')
    runAction(action, { entry, pick: { source: candidate.source, id: candidate.id } })
      .then(result => {
        setEntry(result.entry)
        if (result.created) setPickingSource(true)
        onSaved()
      })
      .catch(err => setError(err.message))
      .finally(() => setBusy(false))
  }

  return (
    <li className="result">
      <div className="result-row">
        <Cover src={candidate.coverUrl} />
        <div className="result-info">
          <p className="result-title">
            {entry ? <Link to={`/album/${entry.id}`}>{candidate.title}</Link> : candidate.title}
          </p>
          <p className="result-artist">{candidate.artist}</p>
          <p className="result-meta">
            {candidateMeta(candidate)}
            {candidate.source === 'musicbrainz' && <span className="badge">MusicBrainz</span>}
            {entry?.archived && <span className="badge">archived</span>}
          </p>
        </div>
        <ActionRow entry={entry} busy={busy} onAction={handleAction} label={candidate.title} />
      </div>
      {error && <p className="status status--error" role="alert">{error}</p>}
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

  function handleSubmit(e) {
    e.preventDefault()
    setSaving(true)
    setError('')
    apiFetch('/shelf', { method: 'POST', body: { pick: { source: 'manual', artist, title }, status: 'to_listen' } })
      .then(result => { setEntry(result.entry); onSaved() })
      .catch(err => setError(err.message))
      .finally(() => setSaving(false))
  }

  if (entry) {
    return (
      <div className="add-anyway">
        <p className="status">
          Saved <Link to={`/album/${entry.id}`}>{entry.album.title}</Link> as unverified.
        </p>
        <SourcePicker entry={entry} onSaved={setEntry} onSkip={() => {}} skipLabel="Skip" />
      </div>
    )
  }

  if (collapsed) {
    return (
      <p className="add-anyway-link">
        <button type="button" className="link-button" onClick={() => setCollapsed(false)}>
          Not finding it? Add it anyway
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
        <button type="submit" className="button" disabled={saving}>{saving ? 'Saving…' : 'Add anyway'}</button>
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
      <p className="eyebrow">Your shelf</p>
      <h2 className="section-title" id="recent-title">Recently added</h2>
      <ul className="recent-list">
        {entries.map(e => (
          <li key={e.id}>
            <Link className="recent-item" to={`/album/${e.id}`}>
              <Cover src={e.album.coverUrl} />
              <span className="recent-text">
                <span className="result-title">{e.album.title}</span>
                <span className="result-artist">{e.album.artist}</span>
                <span className="result-meta">
                  {e.status === 'done' ? 'Done' : 'To Listen'}
                  {e.favorite && ' · ★'}
                  {e.deepDive && ' · Deep dive'}
                  {e.sourceType !== 'manual' && ` · ${sourceLabel(e.sourceType)}`}
                  {!e.album.verified && <span className="badge badge--unverified">unverified</span>}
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
  const [query, setQuery] = useState('')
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
          placeholder="Artist and album, e.g. Mdou Moctar Afrique Victime"
          aria-label="Search albums"
          value={query}
          onChange={e => setQuery(e.target.value)}
          autoFocus
        />
        {loading && <p className="status" aria-live="polite">Searching…</p>}
        {error && <p className="status status--error" role="alert">{error}</p>}

        {showResults && (
          <>
            {results.candidates.length > 0 ? (
              <>
                <p className="result-source">
                  {results.source === 'deezer' ? 'From Deezer' : 'From MusicBrainz (not on Deezer)'} · pick the right one
                </p>
                <ul className="result-list">
                  {results.candidates.map(c => (
                    <CandidateRow key={`${results.query}:${c.source}:${c.id}`} candidate={c} onSaved={() => setSavedCount(n => n + 1)} />
                  ))}
                </ul>
              </>
            ) : (
              !loading && <p className="status">Nothing on Deezer or MusicBrainz for “{results.query}”.</p>
            )}
            <AddAnyway
              key={results.query}
              query={results.query}
              collapsed={results.candidates.length > 0}
              onSaved={() => setSavedCount(n => n + 1)}
            />
          </>
        )}
      </section>
      <RecentlyAdded refreshKey={savedCount} />
    </>
  )
}

export default AddPage
