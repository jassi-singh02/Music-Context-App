import { useCallback, useEffect, useState } from 'react'
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router'
import HomePage from './HomePage'
import CollectionPage from './collection/CollectionPage'
import ReviewsPage from './ReviewsPage'
import ArchivePage from './ArchivePage'
import PilePage from './PilePage'
import RatePage from './RatePage'
import AddPage from './AddPage'
import AlbumPage from './AlbumPage'
import FindAlbumPage from './FindAlbumPage'
import LoginPage from './LoginPage'
import InboxPage from './InboxPage'
import { INBOX_CHANGED } from './recFeedback'
import { apiFetch, AUTH_EXPIRED_EVENT } from './api'
import AccountMenu from './AccountMenu'
import { DemoBar, DemoStart, CoverNotice } from './demo'
import { DemoContext } from './demoContext'
import { SpotifyBanner } from './SpotifyConnect'

// Mailbox icon with the number of recs that arrived since the inbox was last
// opened. Rechecked on every page change and whenever the inbox changes.
function InboxLink() {
  const location = useLocation()
  const [count, setCount] = useState(0)

  useEffect(() => {
    let cancelled = false
    const check = () => apiFetch('/inbox/unread-count')
      .then(data => { if (!cancelled) setCount(data.count) })
      .catch(() => {})
    check()
    window.addEventListener(INBOX_CHANGED, check)
    return () => { cancelled = true; window.removeEventListener(INBOX_CHANGED, check) }
  }, [location.pathname])

  const label = count > 0 ? `Inbox, ${count} new` : 'Inbox'
  return (
    <NavLink to="/inbox" className="site-nav-link inbox-link" aria-label={label} title={label}>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 13l2.5-7.5A2 2 0 0 1 7.4 4h9.2a2 2 0 0 1 1.9 1.5L21 13v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        <path d="M3 13h5l1.5 2.5h5L16 13h5" />
      </svg>
      {count > 0 && <span className="inbox-badge" aria-hidden="true">{count > 99 ? '99+' : count}</span>}
    </NavLink>
  )
}

function App() {
  // 'checking' until /auth/session answers, then 'in' or 'out'.
  // demo: this is the public demo (server/demo), not the real app.
  const [auth, setAuth] = useState({ status: 'checking', lastfmUsername: '', demo: false })
  const navigate = useNavigate()
  const location = useLocation()

  const checkSession = useCallback(() => {
    return apiFetch('/auth/session')
      .then(data => setAuth({ status: 'in', lastfmUsername: data.lastfmUsername, demo: Boolean(data.demo) }))
      .catch(err => setAuth({ status: 'out', lastfmUsername: '', demo: Boolean(err.data?.demo) }))
  }, [])

  useEffect(() => {
    checkSession()
    const onExpired = () => setAuth(prev => ({ ...prev, status: 'out', lastfmUsername: '' }))
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired)
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired)
  }, [checkSession])

  function handleLogin() {
    checkSession().then(() => navigate(location.state?.from || '/', { replace: true }))
  }

  function handleLogout() {
    apiFetch('/auth/logout', { method: 'POST' }).finally(() => {
      setAuth(prev => ({ ...prev, status: 'out', lastfmUsername: '' }))
      navigate('/login', { replace: true })
    })
  }

  let content
  if (auth.status === 'checking') {
    content = null
  } else if (auth.status === 'out') {
    content = (
      <Routes>
        <Route path="/login" element={auth.demo ? <DemoStart onStart={handleLogin} /> : <LoginPage onLogin={handleLogin} />} />
        <Route path="*" element={<Navigate to="/login" replace state={{ from: location.pathname }} />} />
      </Routes>
    )
  } else {
    content = (
      <Routes>
        <Route path="/" element={<CollectionPage />} />
        <Route path="/collection/all" element={<Navigate to="/?view=browse" replace />} />
        <Route path="/history" element={<HomePage />} />
        <Route path="/reviews" element={<ReviewsPage />} />
        {/* Old addresses: the Queue and Listened pages (round 6), the Diary, older lists. */}
        <Route path="/queue" element={<Navigate to="/?view=browse&shelf=queue" replace />} />
        <Route path="/listened" element={<Navigate to="/?view=browse&sort=lastListened" replace />} />
        <Route path="/diary" element={<Navigate to="/reviews" replace />} />
        <Route path="/listening" element={<Navigate to="/history" replace />} />
        <Route path="/collection/favorites" element={<Navigate to="/?view=browse" replace />} />
        <Route path="/archive" element={<ArchivePage />} />
        <Route path="/pile" element={<PilePage />} />
        <Route path="/rate" element={<RatePage />} />
        <Route path="/add" element={<AddPage />} />
        <Route path="/inbox" element={<InboxPage />} />
        <Route path="/album/find" element={<FindAlbumPage />} />
        <Route path="/album/:id" element={<AlbumPage />} />
        <Route path="/login" element={<Navigate to="/" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    )
  }

  return (
    <DemoContext value={auth.demo}>
    <div className="app">
      <header className="masthead">
        <div className="masthead-top">
          <h1 className="masthead-title">
            {auth.status === 'in' ? <Link to="/" className="masthead-home">Music Console</Link> : 'Music Console'}
          </h1>
          {auth.status === 'in' && (
            <nav className="site-nav" aria-label="Main">
              {/* On phones these three move into the account menu (a one-line top bar). */}
              <NavLink to="/" end className="site-nav-link site-nav-link--main">Collection</NavLink>
              <NavLink to="/reviews" className="site-nav-link site-nav-link--main">Reviews</NavLink>
              <NavLink to="/history" className="site-nav-link site-nav-link--main">History</NavLink>
              <NavLink to="/add" className="site-nav-link site-nav-link--add" aria-label="Add album">
                + Add<span className="site-nav-long"> album</span>
              </NavLink>
              <InboxLink />
              <AccountMenu username={auth.lastfmUsername} onLogout={handleLogout} />
            </nav>
          )}
        </div>
      </header>
      {auth.status === 'in' && (auth.demo ? <DemoBar /> : <SpotifyBanner />)}

      <main>{content}</main>

      <footer className="colophon">
        <small>
          © {new Date().getFullYear()} Jaskaran Singh · {auth.demo
            ? 'Invented listening data · Covers from the Cover Art Archive · Context from Wikipedia and MusicBrainz · Moods from ReccoBeats · Recommendations by Claude'
            : 'Listening data from Last.fm · Context from Wikipedia, Wikidata, MusicBrainz and Discogs · Recommendations by Claude'}
        </small>
        {auth.demo && <CoverNotice />}
      </footer>
    </div>
    </DemoContext>
  )
}

export default App
