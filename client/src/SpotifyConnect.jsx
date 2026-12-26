import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { SpotifyIcon } from './icons'
import { CONNECT_HREF, backfillLibrary, disconnectSpotify, formatDay, formatWhen, isPaused, useSpotifyStatus } from './spotify'

// The Spotify part of the account menu: Connect, who's connected, Save my
// Collection (once), Disconnect. Nothing when the server has no Spotify key.
export function SpotifyMenu() {
  const status = useSpotifyStatus()
  const [confirming, setConfirming] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  if (!status?.configured) return null

  function run(work, done) {
    setBusy(true)
    setNote('')
    work()
      .then(result => setNote(done(result)))
      .catch(err => setNote(err.message))
      .finally(() => setBusy(false))
  }

  if (status.status !== 'connected') {
    const expired = status.status === 'expired'
    if (isPaused(status)) {
      return (
        <>
          <p className="acct-spotify acct-spotify--paused"><SpotifyIcon size={14} /><span>Spotify is paused until <strong>{formatWhen(status.pausedUntil)}</strong></span></p>
          <hr className="acct-sep" />
        </>
      )
    }
    return (
      <>
        <a className="acct-item" href={CONNECT_HREF}>
          <span><SpotifyIcon size={14} />{expired ? 'Reconnect Spotify' : 'Connect Spotify'}</span>
          {expired && <span className="acct-val">Login ran out</span>}
        </a>
        <hr className="acct-sep" />
      </>
    )
  }

  const library = status.library
  return (
    <>
      <p className="acct-spotify"><SpotifyIcon size={14} /><span>Spotify · <strong>{status.displayName}</strong></span></p>
      {status.backfilledAt ? (
        library && (library.saved > 0 || library.waiting > 0) && (
          <p className="acct-note">
            {library.saved.toLocaleString()} saved to your library
            {library.waiting > 0 && ` · ${library.waiting.toLocaleString()} waiting for an exact match`}
          </p>
        )
      ) : (
        <button type="button" className="acct-item" disabled={busy}
          onClick={() => run(backfillLibrary, r => `Saving ${r.ready.toLocaleString()} of ${r.albums.toLocaleString()} to your library; the rest wait for an exact match.`)}>
          <span>Save my Collection to Spotify</span>
        </button>
      )}
      {confirming ? (
        <div className="acct-confirm" role="alert">
          <p>Disconnect? Your playlists and saved albums stay in Spotify; they just stop updating.</p>
          <div className="acct-confirm-actions">
            <button type="button" className="button button--danger" disabled={busy}
              onClick={() => run(disconnectSpotify, () => { setConfirming(false); return '' })}>Disconnect</button>
            <button type="button" className="button" disabled={busy} onClick={() => setConfirming(false)}>Keep</button>
          </div>
        </div>
      ) : (
        <button type="button" className="acct-item" onClick={() => setConfirming(true)}>
          <span>Disconnect Spotify</span>
        </button>
      )}
      {note && <p className="acct-note" role="status">{note}</p>}
      <hr className="acct-sep" />
    </>
  )
}

const RETURN_NOTES = {
  connected: name => `Spotify connected${name ? ` as ${name}` : ''}. Switch a shelf on in “Manage your shelves” to keep it as a playlist.`,
  denied: () => 'Spotify wasn’t connected: the permission was declined.',
  failed: () => 'Couldn’t connect Spotify. Try again from the account menu.',
  paused: status => (status?.pausedUntil
    ? `Spotify has paused this app until ${formatWhen(status.pausedUntil)}. Connect again after that.`
    : 'Spotify has paused this app for a while. Connect again later.'),
}

// Under the masthead: what happened on the way back from Spotify, a lost
// login (syncing is paused), or a heads-up a week before the login runs out.
export function SpotifyBanner() {
  const status = useSpotifyStatus()
  const location = useLocation()
  const navigate = useNavigate()
  const [returned, setReturned] = useState(() => new URLSearchParams(location.search).get('spotify'))
  const [dismissed, setDismissed] = useState(false)

  // Read once (above), then take ?spotify= out of the address.
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    if (!params.has('spotify')) return
    params.delete('spotify')
    const search = params.toString()
    navigate({ pathname: location.pathname, search: search ? `?${search}` : '' }, { replace: true })
  }, [location.pathname, location.search, navigate])

  if (dismissed) return null
  let message = null
  let tone = 'info'
  let reconnect = false
  if (returned && RETURN_NOTES[returned]) {
    message = RETURN_NOTES[returned](returned === 'paused' ? status : status?.displayName)
    tone = returned === 'connected' ? 'ok' : 'warn'
  } else if (status?.status === 'expired') {
    message = 'Spotify disconnected: synced shelves are paused until you reconnect.'
    tone = 'warn'
    reconnect = true
  } else if (status?.endingSoon) {
    message = `Your Spotify login runs out on ${formatDay(status.loginEnds)}. Reconnect to keep playlists updating.`
    reconnect = true
  }
  if (!message) return null

  return (
    <div className={`spotify-banner spotify-banner--${tone}`} role="status">
      <SpotifyIcon size={16} />
      <p>{message}</p>
      {reconnect && <a className="button button--primary" href={CONNECT_HREF}>Reconnect</a>}
      <button type="button" className="k-icon" aria-label="Dismiss" title="Dismiss"
        onClick={() => { setDismissed(true); setReturned(null) }}>×</button>
    </div>
  )
}
