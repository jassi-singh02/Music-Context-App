import { useEffect, useState } from 'react'
import { apiFetch } from './api'
import SyncStatus from './SyncStatus'
import { formatPlays } from './shelf'

// Last.fm plays on the album page: the total, which Last.fm names it comes
// from, and a fix for plays filed under another name ("link Last.fm plays").
// onEntry(entry) when linking changes the entry's plays.
function PlaysPanel({ entry, onEntry }) {
  const [detail, setDetail] = useState(null)
  const [error, setError] = useState('')
  const [finding, setFinding] = useState(false)

  function load() {
    return apiFetch(`/shelf/${entry.id}/plays`).then(setDetail).catch(err => setError(err.message))
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry.id])

  function apply(result) {
    setDetail(result.plays)
    onEntry(result.entry)
  }

  function unlink(row) {
    setError('')
    apiFetch(`/shelf/${entry.id}/plays/links/${row.id}`, { method: 'DELETE' })
      .then(apply)
      .catch(err => setError(err.message))
  }

  function handleSynced() {
    load()
    apiFetch(`/shelf/${entry.id}`).then(d => onEntry(d.entry)).catch(() => {})
  }

  const synced = Boolean(detail?.syncedAt)
  const summary = formatPlays(entry, { showZero: true })
  const trackNote = entry.playsTrackCount && entry.plays > 0 ? ` (${entry.playsTrackCount} tracks)` : ''

  return (
    <section className="album-section" aria-labelledby="plays-title">
      <h3 className="album-section-title" id="plays-title">Last.fm plays</h3>
      {error && <p className="status status--error" role="alert">{error}</p>}
      {synced && (
        <>
          <p className="plays-summary">{summary}{trackNote}</p>
          {detail.variants.length > 0 && (
            <ul className="plays-variants">
              {detail.variants.map(row => (
                <li key={row.id}>
                  <span className="plays-variant-name">{row.artist} – {row.title}</span>
                  <span className="plays-variant-count">{row.playcount.toLocaleString()}</span>
                  {row.linked && (
                    <button type="button" className="link-button" onClick={() => unlink(row)}>Unlink</button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {finding ? (
            <PlaysFinder entry={entry} onLinked={apply} onClose={() => setFinding(false)} />
          ) : (
            <p className="plays-fix">
              {entry.plays === 0 ? 'Filed under another name on Last.fm? ' : 'Missing some plays? '}
              <button type="button" className="link-button" onClick={() => setFinding(true)}>Link Last.fm plays</button>
            </p>
          )}
        </>
      )}
      {detail && <SyncStatus onSynced={handleSynced} />}
    </section>
  )
}

// Suggestions (same title by any artist, or the same artist), plus a search
// of your Last.fm library. Linking counts that name's plays for this album.
function PlaysFinder({ entry, onLinked, onClose }) {
  const [query, setQuery] = useState('')
  const [submitted, setSubmitted] = useState('')
  const [candidates, setCandidates] = useState(null)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState(null)

  useEffect(() => {
    const q = submitted ? `?q=${encodeURIComponent(submitted)}` : ''
    let cancelled = false
    apiFetch(`/shelf/${entry.id}/plays/candidates${q}`)
      .then(d => { if (!cancelled) setCandidates(d.candidates) })
      .catch(err => { if (!cancelled) setError(err.message) })
    return () => { cancelled = true }
  }, [entry.id, submitted])

  function link(row) {
    setBusyId(row.id)
    setError('')
    apiFetch(`/shelf/${entry.id}/plays/links`, { method: 'POST', body: { libraryId: row.id } })
      .then(result => { onLinked(result); setCandidates(c => c.filter(x => x.id !== row.id)) })
      .catch(err => setError(err.message))
      .finally(() => setBusyId(null))
  }

  return (
    <div className="plays-finder">
      <form
        className="plays-search"
        onSubmit={e => { e.preventDefault(); setCandidates(null); setSubmitted(query.trim()) }}
      >
        <label className="field field--grow">
          <span className="field-label">Search your Last.fm library</span>
          <input
            className="text-input"
            maxLength={100}
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Album or artist, as Last.fm has it"
          />
        </label>
        <button type="submit" className="button">Search</button>
        <button type="button" className="link-button" onClick={onClose}>Done</button>
      </form>
      {error && <p className="status status--error" role="alert">{error}</p>}
      {candidates === null && !error && <p className="status" aria-live="polite">Looking…</p>}
      {candidates?.length === 0 && (
        <p className="status">{submitted ? `Nothing in your Last.fm library matches “${submitted}”.` : 'No likely matches. Try a search.'}</p>
      )}
      {candidates?.length > 0 && (
        <>
          {!submitted && <p className="plays-finder-lead">Same title or same artist in your Last.fm library:</p>}
          <ul className="plays-variants">
            {candidates.map(row => (
              <li key={row.id}>
                <span className="plays-variant-name">{row.artist} – {row.title}</span>
                <span className="plays-variant-count">{row.playcount.toLocaleString()}</span>
                <button type="button" className="link-button" onClick={() => link(row)} disabled={busyId !== null}>
                  {busyId === row.id ? 'Linking…' : 'Link'}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

export default PlaysPanel
