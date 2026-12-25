// Pure helpers for the album page: titles without guests, the guest list,
// compact numbers, the critics' average and the dates the page shows.

const FEAT = /\s*(?:[([]\s*(?:feat|ft|featuring|with)\.?\s+([^)\]]+)[)\]]|\s(?:feat|ft)\.\s+(.+)$)/i

// "Raid (feat. MED)" → { title: 'Raid', guests: ['MED'] }. Guests live once,
// in the liner notes, so the tracklist shows the bare title.
export function splitGuests(title) {
  const text = String(title || '')
  const match = text.match(FEAT)
  if (!match) return { title: text, guests: [] }
  const names = (match[1] || match[2] || '')
    .split(/\s*(?:,|&|\band\b|\bx\b)\s*/i)
    .map(s => s.trim())
    .filter(Boolean)
  return { title: (text.slice(0, match.index) + text.slice(match.index + match[0].length)).trim(), guests: names }
}

// Every guest with the track numbers they're on, in order of first appearance.
export function guestList(tracklist) {
  const byName = new Map()
  for (const track of tracklist || []) {
    for (const name of splitGuests(track.title).guests) {
      const key = name.toLowerCase()
      if (!byName.has(key)) byName.set(key, { name, tracks: [] })
      byName.get(key).tracks.push(track.position)
    }
  }
  return [...byName.values()]
}

// 14,557,586 → "14.6M", 980,400 → "980k", 1,234 → "1.2k", 812 → "812".
export function compact(n) {
  if (n == null || !Number.isFinite(n)) return '–'
  if (n >= 1e9) return `${trim(n / 1e9)}B`
  if (n >= 1e6) return `${trim(n / 1e6)}M`
  if (n >= 1e4) return `${Math.round(n / 1e3)}k`
  if (n >= 1e3) return `${trim(n / 1e3)}k`
  return String(Math.round(n))
}
const trim = x => (x >= 100 ? String(Math.round(x)) : x.toFixed(1).replace(/\.0$/, ''))

// Aggregators summarise other critics, so they don't count as one.
const AGGREGATORS = /metacritic|anydecentmusic|album of the year|aoty/i

// The critics' scores out of ten, averaged: only "x/y" scores, aggregators left out.
// { average, count } or null.
export function criticAverage(ratings) {
  const scores = []
  for (const r of ratings || []) {
    if (AGGREGATORS.test(r.publication || '')) continue
    const m = String(r.score_text || '').match(/^\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*$/)
    if (!m) continue
    const [value, outOf] = [Number(m[1]), Number(m[2])]
    if (outOf > 0 && value <= outOf) scores.push((value / outOf) * 10)
  }
  if (scores.length === 0) return null
  return { average: scores.reduce((a, b) => a + b, 0) / scores.length, count: scores.length }
}

// The aggregator scores (Metacritic first), for the Reviews tab's lead tile.
export function aggregateScores(ratings) {
  return (ratings || []).filter(r => AGGREGATORS.test(r.publication || ''))
}

// "2004-03-19" → "Mar 19, 2004"; "2004-03" → "Mar 2004"; "2004" → "2004".
export function releaseDate(value) {
  const [y, m, d] = String(value || '').split('-').map(Number)
  if (!y) return null
  if (!m) return String(y)
  const date = new Date(y, m - 1, d || 1)
  return d
    ? date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
    : date.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
}

// Whole days from a date (ISO date or timestamp) to today, in local time.
export function daysAgo(value, now = new Date()) {
  const d = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(...value.split('-').map((n, i) => Number(n) - (i === 1 ? 1 : 0)))
    : new Date(value)
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.round((today - start) / 86400000)
}

export function agoText(days) {
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 45) return `${days} days ago`
  const months = Math.round(days / 30.4)
  if (months < 18) return `${months} months ago`
  const years = Math.round(days / 365.25)
  return `${years} years ago`
}

// The newer of your last logged listen (a date) and your last scrobble (a timestamp).
// { date: Date, from: 'log' | 'lastfm', other: { date, from } | null } or null.
export function lastListened(logDate, scrobbledAt) {
  const log = logDate ? new Date(...logDate.split('-').map((n, i) => Number(n) - (i === 1 ? 1 : 0))) : null
  const fm = scrobbledAt ? new Date(scrobbledAt) : null
  const items = [log && { date: log, from: 'log' }, fm && { date: fm, from: 'lastfm' }].filter(Boolean)
  if (items.length === 0) return null
  // A log entry carries no time: on the same day, it counts as the newer one.
  items.sort((a, b) => dayKey(b.date) - dayKey(a.date) || (a.from === 'log' ? -1 : 1))
  return { ...items[0], other: items[1] || null }
}
const dayKey = d => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate()

// Discogs styles that the header genres don't already say:
// "Experimental" goes when "experimental hip-hop" is a genre.
export function newStyles(styles, genres) {
  const words = (genres || []).join(' ').toLowerCase().replace(/[^a-z0-9]+/g, ' ')
  return (styles || []).filter(style => {
    const key = style.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    return key && !` ${words} `.includes(` ${key} `)
  })
}

// "Stones Throw Records" → "Stones Throw" for the label band.
export function shortLabel(name) {
  return String(name || '').replace(/\s+(Records|Recordings|Music|Ltd\.?|Inc\.?)$/i, '').trim()
}
