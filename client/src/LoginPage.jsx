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

  return (
    <form className="login" onSubmit={handleSubmit} noValidate>
      <h2 className="login-title">Welcome back</h2>
      <p className="login-lead">This console is private. Enter the password to open your shelf.</p>
      <label className="field">
        <span className="field-label">Password</span>
        <input
          type="password"
          className="text-input"
          value={password}
          onChange={e => setPassword(e.target.value)}
          autoComplete="current-password"
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? 'console-password-error' : undefined}
          autoFocus
        />
      </label>
      {error && (
        <p id="console-password-error" className="status status--error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="button button--primary" disabled={submitting}>
        {submitting ? 'Checking…' : 'Log in'}
      </button>
    </form>
  )
}

export default LoginPage
