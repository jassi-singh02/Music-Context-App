import { useEffect, useId, useRef, useState } from 'react'
import Cover from './Cover'
import Icon, { CloseButton } from './icons'
import { Facts, StatusPill } from './badges'
import { apiFetch } from './api'

// How the album's Spotify link was found, in the liner notes' footer
// (housekeeping), with "Wrong album?" to fix it. A choice you make is locked:
// automatic lookups never change it.
//   exact  : UPC or an exact artist + title match
//   guess  : Spotify's best search result (worth a look)
//   manual : yours; with no spotifyId, you said it isn't on Spotify
//   none   : nothing found (looked up again after 30 days)
//   null   : not looked up yet
const WORDS = {
  exact: 'Exact match',
  guess: 'Best guess, worth checking',
  manual: 'Picked by you',
  none: 'Not found on Spotify',
}

function spotifyWords(album) {
  if (album.spotifyMatch === 'manual' && !album.spotifyId) return 'Not on Spotify (your call)'
  return WORDS[album.spotifyMatch] ?? 'Looking it up…'
}

// onChange({ spotifyId, spotifyMatch, spotifyUrl }) after a lookup or a fix.
export function SpotifyMatchLine({ album, onChange }) {
  const [open, setOpen] = useState(false)
  const unchecked = album.spotifyMatch === null

  // Never looked up: wait for the lookup the page visit started.
  useEffect(() => {
    if (!unchecked) return undefined
    let cancelled = false
    apiFetch(`/albums/${album.id}/spotify?wait=1`)
      .then(state => { if (!cancelled && state.spotifyMatch !== null) onChange(state) })
      .catch(() => {})
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [album.id, unchecked])

  const found = Boolean(album.spotifyId)
  return (
    <div className="foot-spotify">
      <span className="foot-label">Spotify</span>
      {album.spotifyMatch === 'guess' && <StatusPill status="guess" small title="Spotify's best search result: worth checking" />}
      {album.spotifyMatch === 'exact' && <StatusPill status="exact" small title="Matched by barcode or exact name" />}
      {album.spotifyMatch !== 'guess' && album.spotifyMatch !== 'exact' && <span className="foot-text">{spotifyWords(album)}</span>}
      {!unchecked && (
        <button type="button" className="k-tool k-tool--quiet" aria-haspopup="dialog" onClick={() => setOpen(true)}>
          {found ? 'Wrong album?' : 'Find it'}
        </button>
      )}
      {open && <SpotifyFixDialog album={album} onChange={onChange} onClose={() => setOpen(false)} />}
    </div>
  )
}

function SpotifyFixDialog({ album, onChange, onClose }) {
  const dialog = useRef(null)
  const id = useId()
  const [candidates, setCandidates] = useState(null)
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(null) // what's being saved
  const [error, setError] = useState('')

  useEffect(() => {
    const el = dialog.current
    el.showModal()
    return () => { if (el.open) el.close() }
  }, [])

  useEffect(() => {
    let cancelled = false
    apiFetch(`/albums/${album.id}/spotify/candidates`)
      .then(result => { if (!cancelled) setCandidates(result.candidates) })
      .catch(err => { if (!cancelled) { setCandidates([]); setError(err.message) } })
    return () => { cancelled = true }
  }, [album.id])

  function save(body, key) {
    setBusy(key)
    setError('')
    apiFetch(`/albums/${album.id}/spotify`, { method: 'PUT', body })
      .then(state => {
        onChange(state)
        dialog.current?.close()
      })
      .catch(err => {
        setError(err.message)
        setBusy(null)
      })
  }

  function handleLink(e) {
    e.preventDefault()
    if (link.trim()) save({ url: link.trim() }, 'link')
  }

  const locked = album.spotifyMatch === 'manual'
  return (
    <dialog ref={dialog} className="rate-dialog spotify-dialog" aria-labelledby={`${id}-title`} onClose={onClose}
      onClick={e => { if (e.target === dialog.current) dialog.current.close() }}>
      <div className="spotify-dialog-body">
        <CloseButton onClick={() => dialog.current.close()} className="dialog-x--corner" />
        <p className="eyebrow">Spotify match</p>
        <h3 className="rate-dialog-title" id={`${id}-title`}>
          {album.title} <span className="rate-dialog-artist">{album.artist}</span>
        </h3>
        <p className="rate-dialog-help">
          Now: {spotifyWords(album).toLowerCase()}. Pick the right album; your choice stays put and playlists use it.
        </p>

        {candidates === null && <p className="status" aria-live="polite">Searching Spotify…</p>}
        {candidates?.length > 0 && (
          <ul className="result-list spotify-choices">
            {candidates.map(c => {
              const current = c.id === album.spotifyId
              return (
                <li className="result" key={c.id}>
                  <div className="result-row">
                    <Cover src={c.coverUrl} />
                    <div className="result-info">
                      <p className="result-title">
                        <a href={c.url} target="_blank" rel="noreferrer">{c.title}<span className="visually-hidden"> (opens Spotify)</span></a>
                      </p>
                      <p className="result-artist">{c.artist}</p>
                      <p className="result-meta badge-line">
                        <Facts label="About this release" items={[c.year, c.type, c.totalTracks && `${c.totalTracks} tracks`]} />
                      </p>
                    </div>
                    {current && locked
                      ? <span className="spotify-current">In use</span>
                      : (
                        <button type="button" className="button" disabled={busy !== null} onClick={() => save({ spotifyId: c.id }, c.id)}>
                          {busy === c.id ? 'Saving…' : current ? 'Keep this one' : 'This one'}
                        </button>
                      )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
        {candidates?.length === 0 && !error && <p className="status">Spotify found nothing under this name. Paste a link if you know where it is.</p>}

        <form className="spotify-paste" onSubmit={handleLink}>
          <label htmlFor={`${id}-link`}>Or paste a Spotify album link</label>
          <div className="spotify-paste-row">
            <input
              id={`${id}-link`}
              className="text-input"
              type="url"
              inputMode="url"
              value={link}
              onChange={e => setLink(e.target.value)}
              placeholder="https://open.spotify.com/album/…"
            />
            <button type="submit" className="button" disabled={!link.trim() || busy !== null}>
              {busy === 'link' ? 'Saving…' : 'Use link'}
            </button>
          </div>
        </form>

        {error && <p className="status status--error" role="alert">{error}</p>}

        <div className="rate-dialog-actions">
          {!(locked && !album.spotifyId) && (
            <button type="button" className="k-tool k-tool--quiet" disabled={busy !== null} onClick={() => save({ none: true }, 'none')}>
              <Icon name="close" size={14} />Not on Spotify
            </button>
          )}
          {locked && (
            <button type="button" className="k-tool k-tool--quiet" disabled={busy !== null} onClick={() => save({ auto: true }, 'auto')}>
              <Icon name="refresh" size={14} />{busy === 'auto' ? 'Looking it up…' : 'Go back to automatic'}
            </button>
          )}
        </div>
      </div>
    </dialog>
  )
}
