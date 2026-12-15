// Shared fetch helper. A 401 from any API call means the session ended, so it
// tells the app to show the login screen.
export const AUTH_EXPIRED_EVENT = 'musicConsole:authExpired'

export async function apiFetch(path, { method = 'GET', body, signal } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    signal,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })

  let data = null
  try {
    data = await res.json()
  } catch {
    // Non-JSON body (e.g. a proxy error page)
  }

  if (res.status === 401 && path !== '/auth/login') {
    window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT))
  }
  if (!res.ok) {
    const error = new Error(data?.error || `Request failed (${res.status})`)
    error.status = res.status
    error.data = data
    throw error
  }
  return data
}
