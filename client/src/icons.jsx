import { useDemo } from './demoContext'

// Small line icons (16 × 16 grid, currentColor), for tool buttons and the
// liner notes. Decorative: the button or row they sit in carries the words.
const PATHS = {
  plus: <path d="M8 3v10M3 8h10" />,
  pin: <><path d="M8 14.5s4.5-4.2 4.5-8a4.5 4.5 0 00-9 0c0 3.8 4.5 8 4.5 8z" /><circle cx="8" cy="6.5" r="1.6" /></>,
  knob: <><circle cx="8" cy="8" r="5.5" /><path d="M8 8l2.6-2.6" /></>,
  mic: <><rect x="5.5" y="1.8" width="5" height="8" rx="2.5" /><path d="M3.5 8a4.5 4.5 0 009 0M8 12.5v2" /></>,
  frame: <><rect x="2" y="2" width="12" height="12" rx="1" /><circle cx="8" cy="8" r="2.6" /></>,
  tag: <><path d="M2 8.5V3h5.5l6.5 6.5-5.5 5.5z" /><circle cx="5.2" cy="6.2" r="1" /></>,
  sync: <path d="M13 7.5A5 5 0 004.2 4.6L3 6M3 3v3h3M3 8.5a5 5 0 008.8 2.9L13 10M13 13v-3h-3" />,
  edit: <path d="M10.5 2.5l3 3L6 13H3v-3z M9 4l3 3" />,
  trash: <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5M7 7v4M9 7v4" />,
  external: <path d="M6 3H3v10h10v-3M9 3h4v4M13 3L7 9" />,
  link: <path d="M6.5 9.5l3-3M7 4.5l1-1a2.8 2.8 0 014 4l-1 1M9 11.5l-1 1a2.8 2.8 0 01-4-4l1-1" />,
  check: <path d="M3 8.5l3.2 3.2L13 4.8" />,
  close: <path d="M4 4l8 8M12 4l-8 8" />,
  chevron: <path d="M5 6.5l3 3 3-3" />,
  archive: <path d="M2.5 3.5h11v3h-11zM3.5 6.5v6h9v-6M6.5 9h3" />,
  refresh: <path d="M13 7.5A5 5 0 004.2 4.6L3 6M3 3v3h3M3 8.5a5 5 0 008.8 2.9L13 10M13 13v-3h-3" />,
  up: <path d="M8 13V3M4 7l4-4 4 4" />,
  down: <path d="M8 3v10M4 9l4 4 4-4" />,
  order: <path d="M5 13V3M2.5 5.5L5 3l2.5 2.5M11 3v10M8.5 10.5L11 13l2.5-2.5" />,
  gear: <><circle cx="8" cy="8" r="2.2" /><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4" /></>,
  arrow: <path d="M3 8h10M9 4l4 4-4 4" />,
  back: <path d="M13 8H3M7 4L3 8l4 4" />,
  unlink: <path d="M7 4.5l1-1a2.8 2.8 0 014 4l-1 1M9 11.5l-1 1a2.8 2.8 0 01-4-4l1-1M3 3l10 10" />,
  filter: <path d="M2.5 3.5h11L9.5 8.5v4l-3 1.5V8.5z" />,
  save: <path d="M3 2.5h8l2.5 2.5v8.5h-11zM5.5 2.5v3.5h5V2.5M5 13.5v-4h6v4" />,
  logout: <path d="M6.5 13.5h-3v-11h3M10 5l3 3-3 3M13 8H6.5" />,
  star: <path d="M8 2l1.8 3.8 4.1.5-3 2.9.8 4.1L8 11.3 4.3 13.3l.8-4.1-3-2.9 4.1-.5z" />,
}

function Icon({ name, size = 16, className = '' }) {
  return (
    <svg
      className={`icon ${className}`}
      viewBox="0 0 16 16"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  )
}

// The × in a dialog's corner (links decision 8).
export function CloseButton({ onClick, label = 'Close', className = '' }) {
  return (
    <button type="button" className={`k-icon dialog-x ${className}`} onClick={onClick} aria-label={label} title={label}>
      <Icon name="close" />
    </button>
  )
}

// Spotify's three arcs in a circle, drawn in the page's own ink (not the
// Spotify logo or its green). The public demo shows a plain "opens another
// site" arrow instead: Spotify's rules don't allow a look-alike of its logo.
export function SpotifyIcon({ size = 20 }) {
  if (useDemo()) return <Icon name="external" size={size} />
  return (
    <svg className="icon" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false"
      fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="12" cy="12" r="10" />
      <path d="M7 9.5c3.5-1 7-.6 10 1M7.5 12.8c3-.8 5.8-.4 8.3.9M8 16c2.3-.6 4.5-.3 6.4.7" />
    </svg>
  )
}

// A small Spotify button for rows and rec cards: the exact album when it's
// matched, else a Spotify search.
export function SpotifyLink({ url, label, className = '' }) {
  if (!url) return null
  const words = url.startsWith('https://open.spotify.com/album/') ? 'Play on Spotify' : 'Search Spotify'
  return (
    <a className={`k-icon spotify-link ${className}`} href={url} target="_blank" rel="noreferrer"
      title={words} aria-label={`${words}: ${label} (opens Spotify)`} onClick={e => e.stopPropagation()}>
      <SpotifyIcon size={18} />
    </a>
  )
}

export default Icon
