import { useEffect, useState } from 'react'
import { apiFetch } from './api'
import { countryName } from './shelf'

// The stored context card. Fetched when the Context tab first opens: shelf
// albums are written on that first open, other albums wait for the button.
// onContext(context) lets the page show the genres in its header.
function ContextCard({ album, initial, onContext }) {
  const [state, setState] = useState(initial ? { status: 'done', context: initial } : { status: 'loading' })

  useEffect(() => {
    if (initial) return undefined
    let cancelled = false
    apiFetch(`/albums/${album.id}/context`)
      .then(data => {
        if (cancelled) return
        if (data.context) {
          setState({ status: 'done', context: data.context })
          onContext(data.context)
        } else setState({ status: 'empty' })
      })
      .catch(err => !cancelled && setState({ status: 'error', error: err.message }))
    return () => { cancelled = true }
    // Runs once per album: the card is keyed by album id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function generate() {
    setState(s => ({ ...s, status: 'writing' }))
    apiFetch(`/albums/${album.id}/context/generate`, { method: 'POST' })
      .then(data => {
        setState({ status: 'done', context: data.context })
        onContext(data.context)
      })
      .catch(err => setState(s => ({ ...s, status: s.context ? 'done' : 'error', error: err.message })))
  }

  if (state.status === 'loading') return <p className="status" aria-live="polite">Loading context… (the first time takes a few seconds)</p>
  if (state.status === 'writing' && !state.context) return <p className="status" aria-live="polite">Writing context…</p>
  if (state.status === 'empty') {
    return (
      <div className="context-empty">
        <p className="status">No context yet for this album.</p>
        <button type="button" className="button" onClick={generate}>Generate context</button>
      </div>
    )
  }
  if (state.status === 'error' && !state.context) {
    return (
      <p className="status status--error" role="alert">
        {state.error} <button type="button" className="link-button" onClick={generate}>Try again</button>
      </p>
    )
  }

  const { context } = state
  const country = countryName(album.country)
  const facts = [
    ['Scene', context.scene],
    ['Era', context.era],
    ['Country', country],
  ].filter(([, value]) => value)

  return (
    <div className="context-card">
      {facts.length > 0 && (
        <dl className="context-facts">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {context.whyItMatters && <p className="notes-prose context-why">{context.whyItMatters}</p>}
      {context.keyTracks.length > 0 && (
        <div className="context-tracks">
          <h4 className="timeline-group">Key tracks</h4>
          <ol className="key-tracks">
            {context.keyTracks.map(t => (
              <li key={t}>
                {t}
                {t === context.whereToStart && <span className="badge badge--new">start here</span>}
              </li>
            ))}
          </ol>
        </div>
      )}
      <p className="context-meta">
        Written by Claude{state.status === 'writing' ? ' · rewriting…' : ''}
        {state.status !== 'writing' && (
          <> · <button type="button" className="link-button" onClick={generate}>Regenerate</button></>
        )}
      </p>
      {state.status === 'error' && <p className="status status--error" role="alert">{state.error}</p>}
    </div>
  )
}

export default ContextCard
