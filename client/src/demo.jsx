import { useState } from 'react'
import { Link } from 'react-router'
import { apiFetch } from './api'
import { useDemo } from './demoContext'
import Icon from './icons'

const CARD_KEY = 'demoCardClosed'

function cardClosed() {
  try {
    return localStorage.getItem(CARD_KEY) === '1'
  } catch {
    return false
  }
}

function rememberCard(closed) {
  try {
    if (closed) localStorage.setItem(CARD_KEY, '1')
    else localStorage.removeItem(CARD_KEY)
  } catch {
    // Private browsing: the card just comes back next time.
  }
}

// The demo's front door, where the real app asks for its password.
export function DemoStart({ onStart }) {
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState('')

  function start() {
    setStarting(true)
    setError('')
    rememberCard(false)
    apiFetch('/demo/start', { method: 'POST' })
      .then(() => onStart())
      .catch(err => { setError(err.message); setStarting(false) })
  }

  return (
    <section className="login" aria-labelledby="demo-start-title">
      <h2 className="login-title" id="demo-start-title">Try Music Console</h2>
      <p className="login-lead">
        A personal record shelf, filled with 100 albums and a made-up listener’s history. Rate, tag, sort and write
        whatever you like: this copy is yours alone, and it’s deleted once you’ve been away for a day.
      </p>
      {error && <p className="status status--error" role="alert">{error}</p>}
      <button type="button" className="button button--primary" onClick={start} disabled={starting}>
        {starting ? 'Setting up your copy…' : 'Try the demo'}
      </button>
    </section>
  )
}

// In the footer: the covers aren't mine, and how to have one taken down.
export function CoverNotice() {
  return (
    <small className="colophon-covers">
      Album covers belong to their copyright owners. To have one removed,{' '}
      <a href="https://github.com/jassi-singh02/Music-Context-App/issues" target="_blank" rel="noreferrer">tell me on GitHub</a>.
    </small>
  )
}

// A line across every page: what this is, and a way back to the beginning.
export function DemoBar() {
  const [state, setState] = useState({ step: 'idle', error: '' }) // idle | asking | working

  function startOver() {
    setState({ step: 'working', error: '' })
    rememberCard(false)
    apiFetch('/demo/reset', { method: 'POST' })
      .then(() => window.location.assign('/'))
      .catch(err => setState({ step: 'idle', error: err.message }))
  }

  return (
    <aside className="demo-bar" aria-label="About this demo">
      {state.step === 'asking' ? (
        <>
          <p>Start over and lose your changes?</p>
          <span className="demo-bar-buttons">
            <button type="button" className="k-tool k-tool--sm" onClick={startOver}>Start over</button>
            <button type="button" className="k-tool k-tool--sm" onClick={() => setState({ step: 'idle', error: '' })}>Cancel</button>
          </span>
        </>
      ) : (
        <>
          <p role={state.error ? 'alert' : undefined}>{state.error || 'Demo: the listening history, ratings and notes are invented.'}</p>
          <span className="demo-bar-buttons">
            <button type="button" className="k-tool k-tool--sm" disabled={state.step === 'working'}
              onClick={() => setState({ step: 'asking', error: '' })}>
              {state.step === 'working' ? 'Starting over…' : 'Start over'}
            </button>
          </span>
        </>
      )}
    </aside>
  )
}

// Three things to try, over the shelves, until it's closed.
export function DemoCard({ albums }) {
  const demo = useDemo()
  const [closed, setClosed] = useState(cardClosed)
  if (!demo || closed) return null
  const album = albums.find(a => a.topShelfPosition === 1) ?? albums[0]

  return (
    <section className="demo-card" aria-labelledby="demo-card-title">
      <h3 className="demo-card-title" id="demo-card-title">Three things to try</h3>
      <ul>
        {album && <li><Link to={`/album/${album.id}`}>Open {album.title}</Link> to read its story.</li>}
        <li><Link to="/?view=map">Pick a mood</Link> and see what fits.</li>
        <li><Link to="/rate">Rate a record</Link> that’s still waiting.</li>
      </ul>
      <button type="button" className="k-tool k-tool--sm demo-card-close" aria-label="Close these suggestions"
        onClick={() => { rememberCard(true); setClosed(true) }}>
        <Icon name="close" size={14} />
      </button>
    </section>
  )
}
