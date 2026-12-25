import { useState } from 'react'
import { Link } from 'react-router'
import Cover from './Cover'
import { apiFetch } from './api'
import { candidateFacts } from './shelf'
import { Facts } from './badges'

export function CandidateList({ candidates, busyId, onPick, busyLabel = 'Matching…' }) {
  return (
    <ul className="result-list">
      {candidates.map(c => (
        <li className="result" key={`${c.source}:${c.id}`}>
          <div className="result-row">
            <Cover src={c.coverUrl} />
            <div className="result-info">
              <p className="result-title">{c.title}</p>
              <p className="result-artist">{c.artist}</p>
              <p className="result-meta badge-line">
                <Facts label="About this release" items={[...candidateFacts(c), c.source === 'musicbrainz' && 'MusicBrainz']} />
              </p>
            </div>
            <button type="button" className="button" disabled={busyId !== null} onClick={() => onPick(c)}>
              {busyId === `${c.source}:${c.id}` ? busyLabel : 'This one'}
            </button>
          </div>
        </li>
      ))}
    </ul>
  )
}

// Fix an unverified album: pick the right release from the saved candidates or
// a fresh search. Ratings, log and source stay with the entry.
function MatchPanel({ entry, onMatched }) {
  const saved = entry.matchCandidates ?? []
  const [query, setQuery] = useState(`${entry.album.artist} ${entry.album.title}`)
  const [results, setResults] = useState(null)
  const [searching, setSearching] = useState(false)
  const [busyId, setBusyId] = useState(null)
  const [error, setError] = useState('')
  const [conflictId, setConflictId] = useState(null)

  function handleSearch(e) {
    e.preventDefault()
    setSearching(true)
    setError('')
    apiFetch(`/search?q=${encodeURIComponent(query.trim())}`)
      .then(data => setResults(data.candidates))
      .catch(err => setError(err.message))
      .finally(() => setSearching(false))
  }

  function handlePick(c) {
    setBusyId(`${c.source}:${c.id}`)
    setError('')
    setConflictId(null)
    apiFetch(`/shelf/${entry.id}/match`, { method: 'POST', body: { pick: { source: c.source, id: c.id } } })
      .then(onMatched)
      .catch(err => {
        if (err.status === 409 && err.data?.albumId) setConflictId(err.data.albumId)
        else setError(err.message)
      })
      .finally(() => setBusyId(null))
  }

  return (
    <section className="album-section match-panel" aria-labelledby="match-title">
      <h3 className="album-section-title" id="match-title">Find the right album</h3>
      <p className="match-lead">
        This album wasn't matched to a catalog entry, so it has no tracklist or year. Pick the right one and
        everything you've logged stays.
      </p>
      {saved.length > 0 && (
        <>
          <p className="eyebrow">Possible matches</p>
          <CandidateList candidates={saved} busyId={busyId} onPick={handlePick} />
        </>
      )}
      <form className="match-search" onSubmit={handleSearch}>
        <label className="field field--grow">
          <span className="field-label">{saved.length > 0 ? 'None of these? Search' : 'Search'}</span>
          <input className="text-input" required minLength={2} maxLength={200} value={query} onChange={e => setQuery(e.target.value)} />
        </label>
        <button type="submit" className="button" disabled={searching}>{searching ? 'Searching…' : 'Search'}</button>
      </form>
      {results && (results.length === 0
        ? <p className="status">No results. Try a shorter search, or leave it unverified.</p>
        : <CandidateList candidates={results} busyId={busyId} onPick={handlePick} />)}
      {conflictId && (
        <p className="status status--error" role="alert">
          That album is already on your shelf as its own entry. <Link to={`/album/${conflictId}`}>Open it</Link>, and
          archive one of the two.
        </p>
      )}
      {error && <p className="status status--error" role="alert">{error}</p>}
    </section>
  )
}

export default MatchPanel
