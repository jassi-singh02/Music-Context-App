import { formatRating } from '../shelf'
import { criticAverage } from './facts'

// The four numbers under the album header, each said once on the page:
// your rating (against the critics), plays (with full listens and days),
// tracks heard (a tick per track), and how long it's been with you.
// listening is GET /albums/:id/listening's result (null while loading).
function StatCards({ album, entry, trackPlays, listening, ratings }) {
  const cards = [
    entry && <RatingCard key="rating" rating={entry.currentRating} critics={criticAverage(ratings)} />,
    album.plays != null && <PlaysCard key="plays" album={album} days={listening?.days} />,
    <HeardCard key="heard" tracks={album.tracklist} trackPlays={trackPlays} />,
    <SinceCard key="since" listening={listening} />,
  ].filter(Boolean)
  return <dl className="stat-cards">{cards}</dl>
}

function Card({ label, children, sub, className = '' }) {
  return (
    <div className={`stat-card ${className}`}>
      <dt className="stat-label">{label}</dt>
      <dd className="stat-body">
        {children}
        {sub && <span className="stat-sub">{sub}</span>}
      </dd>
    </div>
  )
}

function RatingCard({ rating, critics }) {
  const mine = rating == null ? null : Number(rating)
  let sub = null
  if (critics) {
    const avg = Math.round(critics.average * 10) / 10
    const diff = mine == null ? null : Math.round((mine - avg) * 10) / 10
    sub = (
      <>
        Critics <b>{avg.toFixed(1)}</b>
        {diff == null ? ' · not rated by you yet'
          : diff === 0 ? ' · you agree'
            : ` · you’re ${Math.abs(diff).toFixed(1)} ${diff > 0 ? 'higher' : 'lower'}`}
      </>
    )
  } else if (mine == null) {
    sub = 'Rate it when you log a listen'
  }
  return (
    <Card label="Your rating" sub={sub} className="stat-card--rating">
      <span className="stat-big stat-big--accent">{mine == null ? '–' : formatRating(mine)}<small>/10</small></span>
    </Card>
  )
}

function PlaysCard({ album, days }) {
  const full = album.fullListens
  const parts = []
  if (album.plays > 0 && full != null) parts.push(<b key="f">{full === 0 ? 'Not one full listen' : `≈${full.toLocaleString()} full ${full === 1 ? 'listen' : 'listens'}`}</b>)
  if (days) parts.push(<span key="d">on {days.toLocaleString()} different {days === 1 ? 'day' : 'days'}</span>)
  const sub = album.plays === 0 ? 'None on Last.fm yet'
    : parts.length ? parts.reduce((acc, part, i) => (i ? [...acc, ' · ', part] : [part]), []) : null
  return (
    <Card label="Plays" sub={sub}>
      <span className="stat-big">{album.plays.toLocaleString()}</span>
    </Card>
  )
}

function HeardCard({ tracks, trackPlays }) {
  if (!tracks?.length || !trackPlays?.ready) return null
  const counts = trackPlays.tracks.map(t => t.plays)
  const heard = counts.filter(n => n > 0).length
  if (heard === 0) return null
  const max = Math.max(...counts)
  const left = tracks.length - heard
  return (
    <Card label="Tracks heard" sub={left === 0 ? 'Every track' : `${left} still to hear`}>
      <span className="stat-big">{heard}<small>/{tracks.length}</small></span>
      <span className="stat-ticks" aria-hidden="true">
        {counts.map((n, i) => <i key={i} className={n === max ? 'is-max' : n > 0 ? 'is-on' : ''} />)}
      </span>
    </Card>
  )
}

function SinceCard({ listening }) {
  if (!listening?.firstPlayedAt) return null
  const first = new Date(listening.firstPlayedAt)
  const played = listening.years.filter(y => y.plays > 0).length
  const steady = played === listening.years.length
  const day = first.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  return (
    <Card
      label="With you since"
      sub={<>First play <b>{day}</b> · {listening.years.length === 1 ? 'this year' : steady ? 'in every year since' : `played in ${played} of ${listening.years.length} years`}</>}
    >
      <span className="stat-big">{first.getFullYear()}</span>
    </Card>
  )
}

export default StatCards
