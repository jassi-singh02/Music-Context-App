// The badge system (design pass, set B), told apart by shape as well as colour:
// - facts (year, genre, record type, source) in square-cornered boxes;
// - status (Verified ✓, Unverified !, Queued +, Sampled ~, Archived −,
//   Spotify's Exact ✓ and Spotify guess ~) as
//   round pills led by a symbol;
// - your own tags as tickets with a punched hole.

export function Fact({ children, title }) {
  return <span className="fact" title={title}>{children}</span>
}

// A row of facts; empty values are skipped.
export function Facts({ items, label, className = '' }) {
  const shown = items.filter(Boolean)
  if (!shown.length) return null
  return (
    <span className={`facts facts--inline ${className}`} role="list" aria-label={label}>
      {shown.map(f => <span key={f} role="listitem" className="fact">{f}</span>)}
    </span>
  )
}

const PILLS = {
  verified: { kind: 'ok', icon: '✓', text: 'Verified' },
  unverified: { kind: 'warn', icon: '!', text: 'Unverified' },
  queued: { kind: 'accent', icon: '+', text: 'Queued' },
  sampled: { kind: 'muted', icon: '~', text: 'Sampled' },
  archived: { kind: 'muted', icon: '−', text: 'Archived' },
  exact: { kind: 'ok', icon: '✓', text: 'Exact' },
  guess: { kind: 'muted', icon: '~', text: 'Spotify guess' },
}

// status: a key of PILLS; children replace its words. small: rows and cards.
// onCover: pinned to a cover's corner (tiles and ledges).
export function StatusPill({ status, children, small = false, onCover = false, title }) {
  const pill = PILLS[status]
  const classes = ['status-pill', `status-pill--${pill.kind}`, small && 'status-pill--sm', onCover && 'status-pill--on-cover']
  return (
    <span className={classes.filter(Boolean).join(' ')} title={title}>
      <i aria-hidden="true">{pill.icon}</i>{children ?? pill.text}
    </span>
  )
}

// One of your tags. small: after a row's title.
export function TagTicket({ name, small = false, title, children }) {
  return (
    <span className={`ticket ticket--tag${small ? ' ticket--sm' : ''}`} title={title}>
      {name}{children}
    </span>
  )
}
