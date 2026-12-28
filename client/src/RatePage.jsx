import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import Cover from './Cover'
import RatingInput from './RatingInput'
import TagBox from './TagBox'
import Icon, { SpotifyIcon } from './icons'
import { apiFetch } from './api'
import { addTagToEntry, removeTagFromEntry } from './tags'
import { formatRating, todayLocal } from './shelf'
import { inkStamp } from './inkStamp'

// Rate your Collection (D2): Collection albums with no rating that aren't
// queued, one card at a time, most played first. Save writes an undated log
// entry (dated today with "Heard it recently"); Skip sends the album to the
// back of the line, remembered on the server. The session (counts and what
// ← Previous can reopen) survives a trip to the album page and back.
const SESSION_KEY = 'rate-session'
const RATED_PATH = '/?view=browse&shelf=rated'
const EMPTY_SESSION = { rated: 0, skipped: 0, history: [], reviewingSkipped: false }

function readSession() {
  try {
    return { ...EMPTY_SESSION, ...JSON.parse(sessionStorage.getItem(SESSION_KEY)) }
  } catch {
    return EMPTY_SESSION
  }
}

const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

function RatePage() {
  const [line, setLine] = useState(null) // { items, toGo, skipped }
  const [error, setError] = useState('')
  const [session, setSession] = useState(readSession)
  const [reopened, setReopened] = useState(null) // { item, logEntry? } from ← Previous
  const [stopped, setStopped] = useState(false) // "Done for now"
  const [handled, setHandled] = useState(() => new Set()) // ids acted on, until the line reloads

  const load = useCallback(() => apiFetch('/rate')
    .then(next => { setLine(next); setHandled(new Set()); setError('') })
    .catch(err => setError(err.message)), [])

  useEffect(() => { load() }, [load])
  useEffect(() => { sessionStorage.setItem(SESSION_KEY, JSON.stringify(session)) }, [session])

  // Cache the next covers so the card after this one appears at once.
  useEffect(() => {
    for (const item of line?.items.slice(1) ?? []) {
      if (item.entry.album.coverUrl) new Image().src = item.entry.album.coverUrl
    }
  }, [line])

  const next = line?.items.find(i => !handled.has(i.entry.id)) ?? null
  const current = reopened?.item ?? next
  const allDone = line && line.toGo === 0 && line.skipped === 0 && !reopened
  const reachedSkipped = !reopened && next?.skipped && !session.reviewingSkipped
  const showSummary = line && !error && (stopped || allDone || reachedSkipped || (!current && line.items.length === 0))

  function moveOn(item, record, counts) {
    setHandled(set => new Set(set).add(item.entry.id))
    setReopened(null)
    setSession(s => ({
      ...s,
      rated: s.rated + (counts.rated ?? 0),
      skipped: s.skipped + (counts.skipped ?? 0),
      history: record ? [...s.history.slice(-19), record] : s.history,
    }))
    return load()
  }

  // stamp: called once the entry is saved, while the card is still on screen.
  async function save(item, fields, stamp) {
    if (reopened?.logEntry) {
      const logEntry = await apiFetch(`/log/${reopened.logEntry.id}`, { method: 'PATCH', body: fields })
      stamp()
      // Counted when first saved; it goes back on the history as edited.
      return moveOn(item, { item, kind: 'saved', logEntry }, {})
    }
    const { logEntry } = await apiFetch(`/shelf/${item.entry.id}/log`, { method: 'POST', body: fields })
    stamp()
    return moveOn(item, { item, kind: 'saved', logEntry }, { rated: 1 })
  }

  async function skip(item) {
    if (reopened?.logEntry) return moveOn(item, { item, kind: 'saved', logEntry: reopened.logEntry }, {}) // Keep & next
    await apiFetch(`/rate/${item.entry.id}/skip`, { method: 'POST' })
    return moveOn(item, { item, kind: 'skipped' }, { skipped: 1 })
  }

  async function previous() {
    const last = session.history.at(-1)
    if (!last) return
    setError('')
    try {
      if (last.kind === 'skipped') await apiFetch(`/rate/${last.item.entry.id}/skip`, { method: 'DELETE' })
      // A skip taken back no longer counts; a saved entry stays rated while you look at it again.
      setSession(s => ({ ...s, history: s.history.slice(0, -1), skipped: s.skipped - (last.kind === 'skipped' ? 1 : 0) }))
      setStopped(false)
      setReopened(last.kind === 'saved'
        ? { item: last.item, logEntry: last.logEntry }
        : { item: { ...last.item, skipped: false } })
      if (last.kind === 'skipped') await load()
    } catch (err) {
      setError(err.message)
    }
  }

  function startSkipped() {
    setStopped(false)
    setSession(s => ({ ...s, reviewingSkipped: true }))
  }

  const toGo = line ? line.toGo : 0
  const total = session.rated + toGo + (line?.skipped ?? 0)
  const share = total > 0 ? session.rated / total : 0

  return (
    <section className="rate" aria-labelledby="rate-title">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link to="/">Collection</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Rate</span>
      </nav>
      <header className="rate-head">
        <h2 className="section-title" id="rate-title">Rate your Collection</h2>
        {line && !showSummary && (
          <button type="button" className="k-tool" onClick={() => setStopped(true)}>
            <Icon name="check" size={14} />Done for now
          </button>
        )}
      </header>
      {line && !allDone && (
        <div className="rate-progress">
          <p className="rate-progress-text">
            {plural(session.rated, 'rated', 'rated')} this session · {plural(toGo, 'to go', 'to go')}
            {line.skipped > 0 && ` · ${plural(line.skipped, 'skipped', 'skipped')}`}
          </p>
          <div className="rate-bar" role="progressbar" aria-label="Rated this session"
            aria-valuemin={0} aria-valuemax={total} aria-valuenow={session.rated}>
            <span className="rate-bar-fill" style={{ width: `${Math.round(share * 1000) / 10}%` }} />
          </div>
        </div>
      )}

      {error && (
        <p className="status status--error" role="alert">
          {error} <button type="button" className="k-tool k-tool--sm" onClick={load}><Icon name="refresh" size={13} />Try again</button>
        </p>
      )}
      {!line && !error && <p className="status" aria-live="polite">Loading…</p>}

      {showSummary && (
        <Summary session={session} line={line} allDone={allDone} stopped={stopped}
          onKeepGoing={() => setStopped(false)} onSkipped={startSkipped} onPrevious={session.history.length ? previous : null} />
      )}
      {!showSummary && current && (
        <RateCard
          key={`${current.entry.id}-${reopened ? 'again' : 'new'}`}
          item={current}
          logEntry={reopened?.logEntry ?? null}
          onSave={save}
          onSkip={skip}
          onPrevious={session.history.length ? previous : null}
        />
      )}
    </section>
  )
}

function Summary({ session, line, allDone, stopped, onKeepGoing, onSkipped, onPrevious }) {
  if (allDone) {
    return (
      <div className="rate-summary rate-summary--done">
        <span className="rate-stamp" aria-hidden="true">All rated</span>
        <p className="rate-summary-lead">Every album in your Collection has a rating.</p>
        <p className="rate-summary-links">
          {session.rated > 0 && <span>You rated {plural(session.rated, 'album')} this session. </span>}
          <Link to={RATED_PATH}>See your Rated shelf →</Link>
        </p>
      </div>
    )
  }
  return (
    <div className="rate-summary">
      <p className="rate-summary-lead">
        {session.rated > 0 ? `You rated ${plural(session.rated, 'album')} this session.` : 'Nothing rated yet this session.'}
      </p>
      <div className="rate-summary-actions">
        {stopped && line.toGo > 0 && (
          <button type="button" className="button button--primary" onClick={onKeepGoing}>Keep going · {line.toGo.toLocaleString()} to go</button>
        )}
        {line.skipped > 0 && (!stopped || line.toGo === 0) && (
          <button type="button" className="button button--primary" onClick={onSkipped}>
            Go through the {plural(line.skipped, 'skipped album')}
          </button>
        )}
        {onPrevious && (
          <button type="button" className="k-tool" onClick={onPrevious}><Icon name="back" size={14} />Previous</button>
        )}
        <Link className="k-tool" to={RATED_PATH}>See your Rated shelf →</Link>
      </div>
      {line.toGo === 0 && line.skipped > 0 && (
        <p className="rate-summary-note">You’ve been through every album you hadn’t skipped.</p>
      )}
    </div>
  )
}

function RateCard({ item, logEntry, onSave, onSkip, onPrevious }) {
  const id = useId()
  const { entry, topTrack } = item
  const album = entry.album
  const editing = Boolean(logEntry)
  const [rating, setRating] = useState(logEntry?.rating ?? null)
  const [note, setNote] = useState(logEntry?.note ?? '')
  const [recent, setRecent] = useState(Boolean(logEntry?.listenedOn))
  const [tags, setTags] = useState(item.tags)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const cardRef = useRef(null)

  // The rating has focus when a card opens, so ←/→ rate it straight away.
  useEffect(() => {
    document.getElementById(`${id}-rating`)?.focus({ preventScroll: true })
  }, [id])

  function run(work) {
    setBusy(true)
    setError('')
    return work().catch(err => { setError(err.message); setBusy(false) })
  }

  function submit() {
    if (busy) return
    if (rating === undefined) return setError('0.5 to 10, in halves.')
    if (rating === null) return setError('Pick a rating first, or Skip this one.')
    const fields = {
      listenedOn: recent ? (logEntry?.listenedOn ?? todayLocal()) : null,
      rating,
      note: note.trim() || null,
    }
    run(() => onSave(item, fields, () => inkStamp(cardRef.current?.querySelector('.rate-actions'), `Rated ${formatRating(rating)}`)))
  }

  function handleKeyDown(e) {
    if (e.target.closest('.tag-box')) return // the tag box has its own Enter and Esc
    if (e.key === 'Enter') {
      const inNote = e.target.tagName === 'TEXTAREA'
      if (inNote && !(e.metaKey || e.ctrlKey)) return
      if (e.target.tagName === 'BUTTON' || e.target.tagName === 'A') return
      e.preventDefault()
      submit()
    } else if (e.key === 'Escape' && !e.defaultPrevented) {
      e.preventDefault()
      if (!busy) run(() => onSkip(item))
    }
  }

  const playsLine = [
    entry.plays !== null && plural(entry.plays, 'play'),
    entry.fullListens !== null && entry.fullListens > 0 && `≈${plural(entry.fullListens, 'full listen')}`,
  ].filter(Boolean).join(' · ')

  return (
    <article className="rate-card" ref={cardRef} onKeyDown={handleKeyDown} aria-labelledby={`${id}-title`}>
      <div className="album-plate rate-plate">
        <Cover src={album.coverUrl} size="plate" />
      </div>
      <div className="rate-body">
        <div className="rate-album">
          {(item.skipped || editing) && (
            <p className="rate-flag">{editing ? 'Saved · change it or keep it' : 'Skipped before'}</p>
          )}
          <h3 className="rate-title" id={`${id}-title`}><Link to={`/album/${album.id}`}>{album.title}</Link></h3>
          <p className="rate-artist">{album.artist}{album.year && <span className="rate-year"> · {album.year}</span>}</p>
          {playsLine && <p className="rate-plays">{playsLine}</p>}
          {topTrack && (
            <p className="rate-top">Most played: <span className="rate-top-title">“{topTrack.title}”</span> <span className="rate-top-plays">{plural(topTrack.plays, 'play')}</span></p>
          )}
          {album.spotifyUrl && (
            <a className="k-tool rate-spotify" href={album.spotifyUrl} target="_blank" rel="noreferrer">
              <SpotifyIcon size={16} />{album.spotifyId ? 'Play on Spotify' : 'Search Spotify'}<span className="visually-hidden"> (opens Spotify)</span>
            </a>
          )}
        </div>

        <div className="rate-form">
          <div className="field">
            <label className="field-label" htmlFor={`${id}-rating`}>Your rating</label>
            <RatingInput id={`${id}-rating`} value={rating} onChange={setRating} />
          </div>
          <label className="field">
            <span className="field-label">Note <span className="field-hint">optional</span></span>
            <textarea className="text-input" rows={2} maxLength={10000} placeholder="What makes it this score?"
              value={note} onChange={e => setNote(e.target.value)} />
          </label>
          <div className="field">
            <span className="field-label">Tags</span>
            <TagBox
              tags={tags}
              label={`Tags for ${album.title}`}
              onAdd={tag => addTagToEntry(entry.id, tag.name).then(setTags)}
              onRemove={tag => removeTagFromEntry(entry.id, tag.id).then(setTags)}
            />
          </div>
          <label className="check">
            <input type="checkbox" checked={recent} onChange={e => setRecent(e.target.checked)} />
            Heard it recently <span className="field-hint">dates it today, so it counts as a listen</span>
          </label>
        </div>

        {error && <p className="status status--error" role="alert">{error}</p>}
        <div className="rate-actions">
          <button type="button" className="button button--primary" disabled={busy} onClick={submit}>
            {busy ? 'Saving…' : 'Save & next'}
          </button>
          <button type="button" className="button" disabled={busy} onClick={() => run(() => onSkip(item))}>
            {editing ? 'Keep & next' : 'Skip'}
          </button>
          {onPrevious && (
            <button type="button" className="k-tool" disabled={busy} onClick={onPrevious}>
              <Icon name="back" size={14} />Previous
            </button>
          )}
        </div>
        <p className="rate-keys"><kbd>←</kbd> <kbd>→</kbd> rate · <kbd>Enter</kbd> save · <kbd>Esc</kbd> {editing ? 'keep' : 'skip'} · <kbd>⌘/Ctrl Enter</kbd> from the note</p>
      </div>
    </article>
  )
}

export default RatePage
