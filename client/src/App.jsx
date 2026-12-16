import { useCallback, useEffect, useState } from 'react'
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router'
import HomePage from './HomePage'
import CollectionPage from './CollectionPage'
import ListPage from './ListPage'
import DiaryPage from './DiaryPage'
import ArchivePage from './ArchivePage'
import AddPage from './AddPage'
import AlbumPage from './AlbumPage'
import LoginPage from './LoginPage'
import { apiFetch, AUTH_EXPIRED_EVENT } from './api'

function App() {
  // 'checking' until /auth/session answers, then 'in' or 'out'.
  const [auth, setAuth] = useState({ status: 'checking', lastfmUsername: '' })
  const navigate = useNavigate()
  const location = useLocation()

  const checkSession = useCallback(() => {
    return apiFetch('/auth/session')
      .then(data => setAuth({ status: 'in', lastfmUsername: data.lastfmUsername }))
      .catch(() => setAuth({ status: 'out', lastfmUsername: '' }))
  }, [])

  useEffect(() => {
    checkSession()
    const onExpired = () => setAuth({ status: 'out', lastfmUsername: '' })
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired)
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired)
  }, [checkSession])

  function handleLogin() {
    checkSession().then(() => navigate(location.state?.from || '/', { replace: true }))
  }

  function handleLogout() {
    apiFetch('/auth/logout', { method: 'POST' }).finally(() => {
      setAuth({ status: 'out', lastfmUsername: '' })
      navigate('/login', { replace: true })
    })
  }

  let content
  if (auth.status === 'checking') {
    content = null
  } else if (auth.status === 'out') {
    content = (
      <Routes>
        <Route path="/login" element={<LoginPage onLogin={handleLogin} />} />
        <Route path="*" element={<Navigate to="/login" replace state={{ from: location.pathname }} />} />
      </Routes>
    )
  } else {
    content = (
      <Routes>
        <Route path="/" element={<CollectionPage />} />
        <Route path="/collection/all" element={<ListPage view="collection" />} />
        <Route path="/queue" element={<ListPage view="queue" />} />
        <Route path="/listened" element={<ListPage view="listened" />} />
        <Route path="/history" element={<HomePage />} />
        {/* Old addresses (before the Queue / Log / Collection model). */}
        <Route path="/listening" element={<Navigate to="/history" replace />} />
        <Route path="/collection/favorites" element={<Navigate to="/collection/all" replace />} />
        <Route path="/collection/to-listen" element={<Navigate to="/queue" replace />} />
        <Route path="/collection/deep-dive" element={<Navigate to="/queue" replace />} />
        <Route path="/collection/done" element={<Navigate to="/listened" replace />} />
        <Route path="/diary" element={<DiaryPage />} />
        <Route path="/archive" element={<ArchivePage />} />
        <Route path="/add" element={<AddPage />} />
        <Route path="/album/:id" element={<AlbumPage />} />
        <Route path="/login" element={<Navigate to="/" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    )
  }

  return (
    <div className="app">
      <header className="masthead">
        <div className="masthead-top">
          <h1 className="masthead-title">Music Console</h1>
          {auth.status === 'in' && (
            <nav className="site-nav" aria-label="Main">
              <NavLink to="/" end className="site-nav-link">Collection</NavLink>
              <NavLink to="/queue" className="site-nav-link">Queue</NavLink>
              <NavLink to="/listened" className="site-nav-link">Listened</NavLink>
              <NavLink to="/diary" className="site-nav-link">Diary</NavLink>
              <NavLink to="/history" className="site-nav-link">History</NavLink>
              <NavLink to="/add" className="site-nav-link site-nav-link--add">+ Add album</NavLink>
            </nav>
          )}
        </div>
        {auth.status === 'in' && (
          <p className="masthead-user">
            Listening data for <strong>{auth.lastfmUsername}</strong>
            <span className="masthead-user-sep" aria-hidden="true"></span>
            <Link to="/archive" className="masthead-link">Archive</Link>
            <button type="button" className="link-button" onClick={handleLogout}>
              Log out
            </button>
          </p>
        )}
      </header>

      <main>{content}</main>

      <footer className="colophon">
        <small>
          © {new Date().getFullYear()} Jaskaran Singh · Listening data from Last.fm · Context written by Claude
        </small>
      </footer>
    </div>
  )
}

export default App
