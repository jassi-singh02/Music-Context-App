import { useState } from 'react'
import { apiFetch } from './api'
import { formatTimestamp } from './shelf'

// "Check reviews": what critics said, from a web search run only when you
// press the button. Stored on the album; Re-check replaces it.
// onCheck(reviewCheck) keeps the page's copy in step for tab switches.
function ReviewCheck({ album, initial, onCheck }) {
  const [state, setState] = useState(initial ? { status: 'done', check: initial } : { status: 'idle' })

  function run() {
    setState(s => ({ ...s, status: 'checking', error: null }))
    apiFetch(`/albums/${album.id}/review-check`, { method: 'POST' })
      .then(data => {
        setState({ status: 'done', check: data.reviewCheck })
        onCheck(data.reviewCheck)
      })
      .catch(err => setState(s => ({ ...s, status: s.check ? 'done' : 'idle', error: err.message })))
  }

  const { check } = state
  const checking = state.status === 'checking'

  return (
    <section className="review-check" aria-labelledby="review-check-heading">
      <h3 id="review-check-heading" className="timeline-group">
        Reviews
        {check?.verdict && <span className="badge badge--verdict">{check.verdict}</span>}
      </h3>

      {!check && !checking && (
        <div className="context-empty">
          <p className="status">Search the web for what critics said (up to 3 searches, about 20 seconds).</p>
          <button type="button" className="button" onClick={run}>Check reviews</button>
        </div>
      )}
      {checking && !check && <p className="status" aria-live="polite">Checking reviews… (searching the web)</p>}

      {check && (
        <>
          {check.summary && <p className="notes-prose">{check.summary}</p>}
          {check.reviews.length > 0 ? (
            <ul className="review-list">
              {check.reviews.map(r => (
                <li key={`${r.outlet}|${r.url}`}>
                  <a href={r.url} target="_blank" rel="noopener noreferrer">{r.outlet}</a>
                  {r.score && <span className="review-score">{r.score}</span>}
                  <span className="review-site">{r.site}</span>
                  {r.takeaway && <p className="review-takeaway">{r.takeaway}</p>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="status">No reviews with a source turned up.</p>
          )}
          <p className="context-meta" aria-live="polite">
            Checked {formatTimestamp(check.checkedAt)} by Claude with web search
            {checking ? ' · re-checking…' : (
              <> · <button type="button" className="link-button" onClick={run}>Re-check</button></>
            )}
          </p>
        </>
      )}
      {state.error && <p className="status status--error" role="alert">{state.error}</p>}
    </section>
  )
}

export default ReviewCheck
