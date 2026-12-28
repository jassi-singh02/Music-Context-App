import { useEffect, useState } from 'react'
import { apiFetch } from './api'
import SyncStatus from './SyncStatus'
import { useDemo } from './demoContext'
import Icon from './icons'

// Last.fm plays on the album page: the total, which Last.fm names it comes
// from, and a fix for plays filed under another name ("link Last.fm plays").
// onEntry(entry) when linking changes the entry's plays.
function PlaysPanel({ entry, onEntry }) {
  const demo = useDemo()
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

  // The liner notes' footer: when Last.fm last synced (with Sync now), and
  // behind "Plays look wrong?", which Last.fm names count for this album.
  return (
    <div className="foot-plays">
      {error && <p className="status status--error" role="alert">{error}</p>}
      {detail && !demo && <SyncStatus onSynced={handleSynced} />}
      {synced && (
        <details className="fix" open={finding || undefined}>
          <summary>{entry.plays === 0 ? 'No plays? Filed under another name' : 'Plays look wrong?'}</summary>
          {detail.variants.length > 0 && (
            <>
              <p className="fix-lead">These Last.fm names count for this album:</p>
              <ul className="plays-variants">
                {detail.variants.map(row => (
                  <li key={row.id}>
                    <span className="plays-variant-name">{row.artist} – {row.title}</span>
                    <span className="plays-variant-count">{row.playcount.toLocaleString()}</span>
                    {row.linked && (
                      <button type="button" className="k-icon k-icon--sm" onClick={() => unlink(row)}
                        aria-label={`Unlink ${row.artist} – ${row.title}`} title="Unlink">
                        <Icon name="close" size={14} />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
          {finding ? (
            <PlaysFinder entry={entry} onLinked={apply} onClose={() => setFinding(false)} />
          ) : (
            <button type="button" className="k-tool k-tool--sm" onClick={() => setFinding(true)}>
              <Icon name="link" size={14} />Link another name
            </button>
          )}
        </details>
      )}
    </div>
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
        <button type="button" className="button" onClick={onClose}>Done</button>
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
                <button type="button" className="k-tool k-tool--sm" onClick={() => link(row)} disabled={busyId !== null}>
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
