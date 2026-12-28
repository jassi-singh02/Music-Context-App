import { useEffect, useState } from 'react'
import { RecCard, UndoToast } from './RecCard'
import { apiFetch } from './api'
import { announceInbox as announce, useRecFeedback } from './recFeedback'
import { formatDate } from './shelf'
import { useDemo } from './demoContext'

function weekLabel(batch) {
  return `${formatDate(batch.weekStart.slice(0, 10))} – ${formatDate(batch.weekEnd.slice(0, 10))}`
}

function Batch({ batch, first, busyId, feedback }) {
  return (
    <section className="inbox-batch" aria-labelledby={`batch-${batch.id}`}>
      <div className="inbox-batch-head">
        <p className="eyebrow">
          {first ? 'This week' : 'Earlier'} · {weekLabel(batch)}
          {batch.isNew && <span className="sticker" title="New since your last visit">New</span>}
        </p>
        <h3 className="section-title" id={`batch-${batch.id}`}>
          {batch.throughLine || 'Your week in listening'}
        </h3>
        {batch.seed?.topAlbums?.length > 0 && (
          <p className="inbox-seed">From {batch.seed.topAlbums.slice(0, 3).join(', ')}{batch.seed.topAlbums.length > 3 ? ' and more' : ''}.</p>
        )}
      </div>
      {batch.recs.length === 0 ? (
        <p className="status">All cleared.</p>
      ) : (
        <ul className="rec-list">
          {batch.recs.map(rec => <RecCard key={rec.id} rec={rec} busy={busyId !== null} feedback={feedback} />)}
        </ul>
      )}
    </section>
  )
}

// Weekly recommendations, built from the past 7 days of listening, plus
// snoozed recs whose 30 days are up.
function InboxPage() {
  const demo = useDemo()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [generating, setGenerating] = useState(false)

  function load() {
    return apiFetch('/inbox')
      .then(next => { setData(next); announce() })
      .catch(err => setError(err.message))
  }

  const feedback = useRecFeedback(load, setError)

  useEffect(() => {
    load()
  }, [])

  function generate() {
    setGenerating(true)
    setError('')
    apiFetch('/inbox/generate', { method: 'POST' })
      .then(next => { setData(next); announce() })
      .catch(err => setError(err.message))
      .finally(() => setGenerating(false))
  }

  if (!data && !error) return <p className="status" aria-live="polite">Loading…</p>

  const batches = data?.batches ?? []
  const returning = data?.returning ?? []
  const empty = batches.length === 0 && returning.length === 0

  return (
    <article className="inbox">
      <div className="section-head section-head--controls">
        <div>
          <p className="eyebrow">Inbox</p>
          <h2 className="section-title">Weekly recommendations</h2>
        </div>
        <button type="button" className="button" onClick={generate} disabled={generating}>
          {demo ? 'Show another saved batch' : generating ? 'Building… (about 15 seconds)' : 'Generate now'}
        </button>
      </div>
      <p className="inbox-lead">
        A new batch arrives once a week, built from what you played and logged in the past 7 days.
        Add one to your Queue or Collection, rate the pick, and clear it with × when you’re done.
        {demo && ' In this demo the batches were written ahead of time.'}
      </p>
      {error && <p className="status status--error" role="alert">{error}</p>}

      {empty && !error && (
        <p className="status">{demo ? 'The demo has no saved batch yet.' : 'No recommendations yet. The first batch arrives within the hour, or use Generate now.'}</p>
      )}

      {returning.length > 0 && (
        <section className="inbox-batch" aria-labelledby="batch-returning">
          <div className="inbox-batch-head">
            <p className="eyebrow">Back from later</p>
            <h3 className="section-title" id="batch-returning">You asked to see these again</h3>
          </div>
          <ul className="rec-list">
            {returning.map(rec => <RecCard key={rec.id} rec={rec} busy={feedback.busyId !== null} feedback={feedback} />)}
          </ul>
        </section>
      )}

      {batches.map((batch, i) => (
        <Batch key={batch.id} batch={batch} first={i === 0} busyId={feedback.busyId} feedback={feedback} />
      ))}

      <UndoToast toast={feedback.toast} onUndo={feedback.undo} />
    </article>
  )
}

export default InboxPage
