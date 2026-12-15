import { useCallback, useEffect, useState } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router'
import HomePage from './HomePage'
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
        <Route path="/" element={<HomePage />} />
        <Route path="/login" element={<Navigate to="/" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    )
  }

  return (
    <div className="app">
      <header className="masthead">
        <h1 className="masthead-title">Music Console</h1>
        <p className="masthead-tagline">For each album, click to see AI generated context</p>
        {auth.status === 'in' && (
          <p className="masthead-user">
            Listening data for <strong>{auth.lastfmUsername}</strong>
            <span className="masthead-user-sep" aria-hidden="true"></span>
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
