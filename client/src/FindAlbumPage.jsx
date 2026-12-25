import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { CandidateList } from './MatchPanel'
import { apiFetch } from './api'

// /album/find?artist=&title=: the album page for a name you've heard, in your
// Collection or not. An album the app knows (or can match with confidence)
// opens straight away; otherwise you pick the right release here. Nothing goes
// in your Collection until you add it on its page.
function FindAlbumPage() {
  const [params] = useSearchParams()
  const artist = params.get('artist') ?? ''
  const title = params.get('title') ?? ''
  const navigate = useNavigate()
  const [state, setState] = useState({ status: 'finding' }) // finding | choose { candidates } | error { error }
  const [query, setQuery] = useState(`${artist} ${title}`.trim())
  const [results, setResults] = useState(null)
  const [searching, setSearching] = useState(false)
  const [busyId, setBusyId] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!artist || !title) return undefined
    let cancelled = false
    apiFetch('/albums/resolve', { method: 'POST', body: { artist, title } })
      .then(result => {
        if (cancelled) return
        if (result.albumId) navigate(`/album/${result.albumId}`, { replace: true })
        else setState({ status: 'choose', candidates: result.candidates ?? [] })
      })
      .catch(err => { if (!cancelled) setState({ status: 'error', error: err.message }) })
    return () => { cancelled = true }
  }, [artist, title, navigate])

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
    apiFetch('/albums/resolve', { method: 'POST', body: { pick: { source: c.source, id: c.id }, artist, title } })
      .then(result => navigate(`/album/${result.albumId}`, { replace: true }))
      .catch(err => { setError(err.message); setBusyId(null) })
  }

  if (!artist || !title) return <p className="status status--error" role="alert">This link needs an artist and an album title.</p>

  return (
    <article className="album-page find-album">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link to="/">Collection</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Album</span>
      </nav>
      <header className="find-album-head">
        <h2 className="album-page-title">{title}</h2>
        <p className="album-page-artist">{artist}</p>
      </header>

      {state.status === 'finding' && (
        <p className="status" aria-live="polite">Finding this album… a first visit takes a few seconds.</p>
      )}
      {state.status === 'error' && <p className="status status--error" role="alert">{state.error}</p>}

      {state.status === 'choose' && (
        <section className="album-section match-panel" aria-labelledby="find-title">
          <h3 className="album-section-title" id="find-title">Which album is it?</h3>
          <p className="match-lead">
            There’s no sure match for this name in the catalog. Pick the right release to open its page.
            It won’t be added to your Collection.
          </p>
          {state.candidates.length > 0 && (
            <>
              <p className="eyebrow">Possible matches</p>
              <CandidateList candidates={state.candidates} busyId={busyId} onPick={handlePick} busyLabel="Opening…" />
            </>
          )}
          <form className="match-search" onSubmit={handleSearch}>
            <label className="field field--grow">
              <span className="field-label">{state.candidates.length > 0 ? 'None of these? Search' : 'Search'}</span>
              <input className="text-input" required minLength={2} maxLength={200} value={query} onChange={e => setQuery(e.target.value)} />
            </label>
            <button type="submit" className="button" disabled={searching}>{searching ? 'Searching…' : 'Search'}</button>
          </form>
          {results && (results.length === 0
            ? <p className="status">No results. Try a shorter search.</p>
            : <CandidateList candidates={results} busyId={busyId} onPick={handlePick} busyLabel="Opening…" />)}
          {error && <p className="status status--error" role="alert">{error}</p>}
        </section>
      )}
    </article>
  )
}

export default FindAlbumPage
