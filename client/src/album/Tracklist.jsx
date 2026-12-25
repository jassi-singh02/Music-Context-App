import { useState } from 'react'
import { formatTimestamp } from '../shelf'
import { compact, splitGuests } from './facts'

function formatDuration(seconds) {
  if (!seconds) return ''
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

const norm = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

const SORTS = [
  { id: 'album', label: 'Album order' },
  { id: 'me', label: 'Me' },
  { id: 'all', label: 'Everyone' },
]

// The tracklist with two lanes per row: Me (your scrobbles, as a heat tint
// and a count) and Everyone (all Last.fm listeners, every spelling of the
// track added up, as a bar and a compact count). Sort by album order, your
// plays or everyone's. Badges: your #1, Last.fm's #1, and Claude's "Start
// here". Guests come out of the titles; the liner notes list them once.
// everyone: undefined while loading, null when Last.fm has nothing.
function Tracklist({ tracks, trackPlays, everyone, startWith }) {
  const [sort, setSort] = useState('album')
  const mine = trackPlays?.ready ? trackPlays.tracks.map(t => t.plays) : null
  const theirs = everyone?.tracks?.some(n => n != null) ? everyone.tracks : null
  const meMax = mine ? Math.max(0, ...mine) : 0
  // Never played: the Plays card says so, so there's no lane of dashes.
  const showMe = Boolean(mine) && meMax > 0
  const showAll = everyone === undefined || Boolean(theirs)
  const loadingAll = everyone === undefined

  const allMax = theirs ? Math.max(0, ...theirs.filter(n => n != null)) : 0
  const startKey = norm(startWith)

  const rows = tracks.map((t, i) => {
    const { title } = splitGuests(t.title)
    return {
      ...t,
      shown: title,
      me: mine ? mine[i] : null,
      last: trackPlays?.ready ? trackPlays.tracks[i].lastPlayedAt : null,
      all: theirs ? theirs[i] : null,
      start: Boolean(startKey) && (norm(title) === startKey || norm(t.title) === startKey),
    }
  })
  if (sort === 'me' && showMe) rows.sort((a, b) => b.me - a.me || (b.all ?? -1) - (a.all ?? -1) || a.position - b.position)
  if (sort === 'all' && theirs) rows.sort((a, b) => (b.all ?? -1) - (a.all ?? -1) || a.position - b.position)

  const seconds = tracks.reduce((sum, t) => sum + (t.duration || 0), 0)
  const short = tracks.filter(t => t.duration && t.duration < 180).length
  const meta = [
    `${tracks.length} ${tracks.length === 1 ? 'track' : 'tracks'}`,
    seconds ? `${Math.round(seconds / 60)} min` : null,
    short > tracks.length / 2 ? `${short} under three minutes` : null,
  ].filter(Boolean).join(' · ')
  const sorts = SORTS.filter(s => s.id === 'album' || (s.id === 'me' ? showMe : Boolean(theirs)))
  const lanes = `${showMe ? ' tl--me' : ''}${showAll ? ' tl--all' : ''}`

  return (
    <section className="album-section tl" aria-labelledby="tracks-title">
      <div className="tl-head">
        <div>
          <h3 className="album-section-title" id="tracks-title">Tracklist</h3>
          <span className="tl-meta">{meta}</span>
        </div>
        {sorts.length > 1 && (
          <div className="seg" role="group" aria-label="Sort tracks">
            <span className="seg-label" aria-hidden="true">Sort</span>
            {sorts.map(s => (
              <button key={s.id} type="button" aria-pressed={sort === s.id} onClick={() => setSort(s.id)}>{s.label}</button>
            ))}
          </div>
        )}
      </div>
      <ol className={`trk${lanes}`}>
        {(showMe || showAll) && (
          <li className="trk-head" aria-hidden="true">
            <span /><span>Track</span>
            {showMe && <span className="trk-me">Me</span>}
            {showAll && <span className="trk-all"><em>Last.fm</em>Everyone</span>}
          </li>
        )}
        {rows.map(row => {
          const tint = row.me > 0 && meMax > 0 ? Math.round(6 + (row.me / meMax) * 24) : 0
          const lfTop = theirs && row.all != null && row.all === allMax
          const meTop = row.me > 0 && row.me === meMax
          const tip = [
            row.shown,
            showMe ? (row.me > 0 ? `you ${row.me} ${row.me === 1 ? 'play' : 'plays'}${row.last ? `, last ${formatTimestamp(row.last)}` : ''}` : 'you haven’t played it') : null,
            theirs && row.all != null ? `everyone ${row.all.toLocaleString()} plays` : null,
          ].filter(Boolean).join(' · ')
          return (
            <li
              key={row.position}
              className={`${showMe && !row.me ? 'is-unplayed' : ''}${lfTop ? ' is-lf-top' : ''}`}
              style={tint ? { '--heat': `${tint}%` } : undefined}
              title={tip}
            >
              <span className="trk-n">{row.position}</span>
              <span className="trk-title">
                <span className="trk-name">{row.shown}</span>
                {row.duration > 0 && <span className="trk-dur">{formatDuration(row.duration)}</span>}
                {meTop && <span className="tbadge tbadge--me">Your #1</span>}
                {lfTop && <span className="tbadge tbadge--lf"><span className="tbadge-mark" aria-hidden="true">fm</span>Last.fm #1</span>}
                {row.start && <span className="tbadge tbadge--start"><span aria-hidden="true">▶ </span>Start here</span>}
              </span>
              {showMe && (
                <span className={`trk-me${row.me ? '' : ' is-zero'}`}>
                  <span aria-hidden="true">{row.me || '–'}</span>
                  <span className="visually-hidden">{row.me ? `${row.me} plays by you` : 'Not played by you'}</span>
                </span>
              )}
              {showAll && (
                <span className="trk-all">
                  <span className="trk-bar" aria-hidden="true">
                    {row.all > 0 && <i style={{ width: `${Math.max(2, (row.all / allMax) * 100)}%` }} />}
                  </span>
                  <span className="trk-all-n">
                    <span aria-hidden="true">{loadingAll ? '…' : compact(row.all)}</span>
                    {!loadingAll && <span className="visually-hidden">{row.all == null ? 'Not on Last.fm' : `${row.all.toLocaleString()} plays by everyone on Last.fm`}</span>}
                  </span>
                </span>
              )}
            </li>
          )
        })}
      </ol>
      {(showMe || theirs) && (
        <p className="tl-key">
          {showMe && <span><i className="tl-key-me" aria-hidden="true" />Me: your plays (deeper = more)</span>}
          {theirs && <span><i className="tl-key-all" aria-hidden="true" />Everyone: plays by all Last.fm listeners, every spelling added up</span>}
        </p>
      )}
    </section>
  )
}

export default Tracklist
