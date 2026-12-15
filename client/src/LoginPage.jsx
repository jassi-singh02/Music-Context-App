import { useState } from 'react'
import { apiFetch } from './api'

function LoginPage({ onLogin }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  function handleSubmit(e) {
    e.preventDefault()
    if (!password) {
      setError('Enter the password.')
      return
    }
    setSubmitting(true)
    setError('')
    apiFetch('/auth/login', { method: 'POST', body: { password } })
      .then(() => onLogin())
      .catch(err => {
        setError(err.message)
        setSubmitting(false)
      })
  }

  // Reuses the old username-form styles until the Phase 1 redesign.
  return (
    <form className="username-form" onSubmit={handleSubmit} noValidate>
      <label htmlFor="console-password" className="username-label">
        Password
      </label>
      <p className="username-hint">This console is private.</p>
      <div className="username-input-row">
        <input
          id="console-password"
          type="password"
          className="username-input"
          value={password}
          onChange={e => setPassword(e.target.value)}
          autoComplete="current-password"
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? 'console-password-error' : undefined}
          autoFocus
        />
        <button type="submit" className="button button--primary" disabled={submitting}>
          {submitting ? 'Checking…' : 'Log in'}
        </button>
      </div>
      {error && (
        <p id="console-password-error" className="status status--error" role="alert">
          {error}
        </p>
      )}
    </form>
  )
}

export default LoginPage
