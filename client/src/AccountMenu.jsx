import { useEffect, useId, useRef, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router'
import Icon from './icons'
import { useTheme } from './theme'
import { useDemo } from './demoContext'
import { SpotifyMenu } from './SpotifyConnect'

const MENU_WIDTH = 220

const THEME_LABEL = { auto: 'Auto', light: 'Light', dark: 'Dark' }
const THEME_NEXT = { auto: 'light', light: 'dark', dark: 'auto' }

// Sun, moon, or a half-filled circle for Auto (follows your device).
function ThemeIcon({ pref }) {
  if (pref === 'light') {
    return (
      <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
        <circle cx="8" cy="8" r="3" />
        <path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1" />
      </svg>
    )
  }
  if (pref === 'dark') {
    return (
      <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="currentColor">
        <path d="M13.5 10.2A6 6 0 0 1 5.8 2.5a6 6 0 1 0 7.7 7.7Z" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
      <circle cx="8" cy="8" r="6" />
      <path d="M8 2a6 6 0 0 1 0 12Z" fill="currentColor" stroke="none" />
    </svg>
  )
}

// The account menu at the end of the nav: Archive, the theme (Auto → Light →
// Dark), your Spotify connection and Log out, under your Last.fm name. A disclosure: Escape, a click
// outside or moving to another page closes it.
function AccountMenu({ username, onLogout }) {
  const [open, setOpen] = useState(false)
  // The menu hangs from the chip's right edge, or its left when there's no room (the nav wraps on phones).
  const [alignLeft, setAlignLeft] = useState(false)
  const [pref, nextTheme] = useTheme()
  const demo = useDemo()
  const box = useRef(null)
  const button = useRef(null)
  const menuId = useId()
  const { pathname } = useLocation()
  const [openedOn, setOpenedOn] = useState(pathname)
  if (openedOn !== pathname) {
    setOpenedOn(pathname)
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return undefined
    const onPointer = e => { if (!box.current?.contains(e.target)) setOpen(false) }
    const onKey = e => {
      if (e.key === 'Escape') { setOpen(false); button.current?.focus() }
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const name = username || 'Account'
  const themeTitle = pref === 'auto' ? 'Auto (follows your device)' : THEME_LABEL[pref]

  return (
    <div className="acct-box" ref={box}>
      <button type="button" ref={button} className="acct" aria-expanded={open} aria-controls={menuId}
        title={username && !demo ? `Listening data for ${username}` : undefined}
        onClick={() => {
          if (!open) setAlignLeft(button.current.getBoundingClientRect().right < MENU_WIDTH + 16)
          setOpen(o => !o)
        }}>
        <span className="acct-av" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>
        <span className="acct-name">{name}</span>
        <Icon name="chevron" size={12} className={`acct-chev${open ? ' is-open' : ''}`} />
      </button>
      <div className={`acct-menu${alignLeft ? ' acct-menu--left' : ''}`} id={menuId} hidden={!open}>
        {username && !demo && <p className="acct-who">Listening data for <strong>{username}</strong></p>}
        {/* Phones only: the main pages, which leave the top bar there. */}
        <div className="acct-main">
          <NavLink to="/" end className="acct-item">Collection</NavLink>
          <NavLink to="/reviews" className="acct-item">Reviews</NavLink>
          <NavLink to="/history" className="acct-item">History</NavLink>
          <hr className="acct-sep" />
        </div>
        <Link to="/archive" className="acct-item">
          <span><Icon name="archive" size={14} />Archive</span>
          <Icon name="arrow" size={12} className="acct-go" />
        </Link>
        <button type="button" className="acct-item" onClick={nextTheme}
          aria-label={`Theme: ${themeTitle}. Switch to ${THEME_LABEL[THEME_NEXT[pref]]}`}>
          <span><ThemeIcon pref={pref} />Theme</span>
          <span className="acct-val">{THEME_LABEL[pref]}</span>
        </button>
        <hr className="acct-sep" />
        <SpotifyMenu />
        <button type="button" className="acct-item" onClick={onLogout}>
          <span><Icon name="logout" size={14} />{demo ? 'Leave the demo' : 'Log out'}</span>
        </button>
      </div>
    </div>
  )
}

export default AccountMenu
