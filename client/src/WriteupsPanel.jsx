import { useEffect, useState } from 'react'
import { apiFetch } from './api'
import { formatTimestamp } from './shelf'

// The Context tab: what's been written about the album, from Wikipedia and
// MusicBrainz (stored) and Discogs (live). Nothing here comes from Claude,
// apart from an old "Start with" pick, labelled as such.
// onFacts(facts) updates the header's genre chips after a first fetch.

function paragraphs(text) {
  return String(text || '').split(/\n{2,}|\n/).map(p => p.trim()).filter(Boolean)
}

// First paragraph, with the rest behind "Read more".
function Expandable({ text, id }) {
  const [open, setOpen] = useState(false)
  const parts = paragraphs(text)
  if (parts.length === 0) return null
  const shown = open ? parts : parts.slice(0, 1)
  return (
    <div className="writeup-text">
      <div id={id}>
        {shown.map((p, i) => <p key={i} className="notes-prose">{p}</p>)}
      </div>
      {parts.length > 1 && (
        <button type="button" className="link-button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(o => !o)}>
          {open ? 'Show less' : 'Read more'}
        </button>
      )}
    </div>
  )
}

function Attribution({ children }) {
  return <p className="writeup-source">{children}</p>
}

function WikipediaCredit({ url }) {
  return (
    <Attribution>
      From <a href={url} target="_blank" rel="noopener noreferrer">Wikipedia</a>, CC BY-SA 4.0
    </Attribution>
  )
}

function CriticScores({ ratings, url }) {
  return (
    <section className="writeup-block" aria-labelledby="critic-scores">
      <h3 className="timeline-group" id="critic-scores">Critic scores</h3>
      <table className="ratings-table">
        <tbody>
          {ratings.map(r => (
            <tr key={`${r.publication}|${r.score_text}`}>
              <th scope="row">
                {r.url
                  ? <a href={r.url} target="_blank" rel="noopener noreferrer">{r.publication}</a>
                  : r.publication}
              </th>
              <td>{r.score_text}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <WikipediaCredit url={url} />
    </section>
  )
}

function About({ person, label }) {
  if (!person?.summary) return null
  const id = `about-${person.role}`
  return (
    <section className="writeup-block" aria-labelledby={`${id}-heading`}>
      <h3 className="timeline-group" id={`${id}-heading`}>{label}: {person.name}</h3>
      <Expandable text={person.summary} id={`${id}-text`} />
      {person.url && <WikipediaCredit url={person.url} />}
    </section>
  )
}

function DiscogsBlock({ discogs }) {
  const chips = discogs.styles.length ? discogs.styles : discogs.genres
  return (
    <section className="writeup-block" aria-labelledby="discogs-heading">
      <h3 className="timeline-group" id="discogs-heading">Discogs</h3>
      {chips.length > 0 && (
        <ul className="chips" aria-label="Discogs styles">
          {chips.map(s => <li key={s} className="chip">{s}</li>)}
        </ul>
      )}
      {discogs.rating && (
        <p className="writeup-rating">
          <span className="writeup-rating-value">{discogs.rating.average.toFixed(2)}</span> / 5
          · {discogs.rating.count.toLocaleString()} {discogs.rating.count === 1 ? 'rating' : 'ratings'}
        </p>
      )}
      {discogs.notes && <Expandable text={discogs.notes} id="discogs-notes" />}
      <Attribution>
        <a href={discogs.url} target="_blank" rel="noopener">Data provided by Discogs</a>
      </Attribution>
    </section>
  )
}

function WriteupsPanel({ album, onFacts }) {
  const [state, setState] = useState({ status: 'loading' })
  const [discogs, setDiscogs] = useState(null)

  function loadDiscogs(writeups) {
    if (!writeups.hasDiscogs) return setDiscogs(null)
    apiFetch(`/albums/${album.id}/discogs`)
      .then(data => setDiscogs(data.discogs))
      .catch(() => setDiscogs(null)) // a source that fails just doesn't show
  }

  function show(writeups) {
    setState({ status: 'done', writeups })
    onFacts({ genres: writeups.genres, scene: writeups.scene, isClassical: writeups.isClassical })
    loadDiscogs(writeups)
  }

  useEffect(() => {
    let cancelled = false
    apiFetch(`/albums/${album.id}/writeups`)
      .then(data => { if (!cancelled) show(data.writeups) })
      .catch(err => !cancelled && setState({ status: 'error', error: err.message }))
    return () => { cancelled = true }
    // Runs once per album: the panel is keyed by album id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function refresh() {
    setState(s => ({ ...s, refreshing: true }))
    apiFetch(`/albums/${album.id}/writeups/refresh`, { method: 'POST' })
      .then(data => show(data.writeups))
      .catch(() => setState(s => ({ ...s, refreshing: false })))
  }

  if (state.status === 'loading') {
    return <p className="status" aria-live="polite">Gathering what’s been written about this album… (the first time can take half a minute)</p>
  }
  if (state.status === 'error') return <p className="status status--error" role="alert">{state.error}</p>

  const w = state.writeups
  const wiki = w.wikipedia
  const hasAlbumText = Boolean(wiki && (wiki.summary || wiki.reception))
  // Classical: composer and performer, each labelled. Otherwise the artist's
  // summary stands in only when the album itself has nothing written.
  const people = w.isClassical
    ? [[w.artist, 'About the composer'], [w.performer, 'About the performer']]
    : hasAlbumText ? [] : [[w.artist, 'About the artist']]
  const shownPeople = people.filter(([p]) => p?.summary)
  const nothing = !hasAlbumText && w.ratings.length === 0 && shownPeople.length === 0 && !discogs

  return (
    <div className="writeups">
      {(w.scene || w.startWith) && (
        <dl className="context-facts">
          {w.scene && <div><dt>Scene</dt><dd>{w.scene}</dd></div>}
          {w.startWith && (
            <div>
              <dt>Start with</dt>
              <dd>{w.startWith} <span className="writeup-aside">· Claude’s pick (earlier)</span></dd>
            </div>
          )}
        </dl>
      )}

      {w.ratings.length > 0 && <CriticScores ratings={w.ratings} url={wiki.url} />}

      {hasAlbumText && (
        <section className="writeup-block" aria-labelledby="wiki-heading">
          <h3 className="timeline-group" id="wiki-heading">From Wikipedia</h3>
          {wiki.summary && <Expandable text={wiki.summary} id="wiki-summary" />}
          {wiki.reception && (
            <>
              <h4 className="writeup-subhead">{wiki.receptionHeading || 'Critical reception'}</h4>
              <Expandable text={wiki.reception} id="wiki-reception" />
            </>
          )}
          <WikipediaCredit url={wiki.url} />
        </section>
      )}

      {shownPeople.map(([person, label]) => <About key={label} person={person} label={label} />)}

      {discogs && <DiscogsBlock discogs={discogs} />}

      {nothing && <p className="status">Nothing written about this album yet.</p>}

      <section className="writeup-block" aria-labelledby="links-heading">
        <h3 className="timeline-group" id="links-heading">Elsewhere</h3>
        <ul className="writeup-links">
          {w.links.map(l => (
            <li key={l.label}>
              <a href={l.url} target="_blank" rel="noopener noreferrer">{l.label} ↗</a>
            </li>
          ))}
        </ul>
      </section>

      <p className="context-meta" aria-live="polite">
        {w.fetchedAt ? `Gathered ${formatTimestamp(w.fetchedAt)}` : 'Not gathered yet'}
        {state.refreshing ? ' · refreshing…' : (
          <> · <button type="button" className="link-button" onClick={refresh}>Refresh</button></>
        )}
      </p>
    </div>
  )
}

export default WriteupsPanel
