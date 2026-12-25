import { useRef, useState } from 'react'

// The Listening log's charts, from your scrobbles of this album:
// A, every month since the first play (the peak, the longest gap and your
// latest log entry marked); B, the hours and weekdays you play it; C, your
// sittings (plays under 30 minutes apart): whole album or one track.
// Each chart has a hover tooltip and a table view.

const monthFormat = tz => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit' })
const monthOf = (format, date) => format.format(new Date(date)).slice(0, 7)
const monthName = key => {
  const [y, m] = key.split('-').map(Number)
  return new Date(y, m - 1, 15).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
}
const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`
const pct = (i, n) => `${(((i + 0.5) / n) * 100).toFixed(2)}%`

// A tooltip that follows the pointer over any [data-tip] inside the chart.
function useTip() {
  const [tip, setTip] = useState(null)
  const box = useRef(null)
  const handlers = {
    onMouseMove: e => {
      const el = e.target.closest?.('[data-tip]')
      if (!el) { setTip(null); return }
      const width = box.current?.offsetWidth || 180
      setTip({ text: el.dataset.tip, x: Math.min(e.clientX + 14, window.innerWidth - width - 8), y: e.clientY - 40 })
    },
    onMouseLeave: () => setTip(null),
  }
  const node = tip && <div ref={box} className="chart-tip" style={{ left: tip.x, top: tip.y }} role="presentation">{tip.text}</div>
  return [handlers, node]
}

function TableView({ head, rows }) {
  return (
    <details className="tv">
      <summary>Show as a table</summary>
      <table>
        <thead><tr>{head.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
      </table>
    </details>
  )
}

function ListeningCharts({ listening, log, trackCount }) {
  if (!listening || listening.total === 0) return null
  return (
    <div className="charts">
      <MonthsChart listening={listening} log={log} />
      {listening.total >= 5 && (
        <div className="chart-row">
          <HoursChart listening={listening} />
          <SittingsChart listening={listening} trackCount={trackCount} />
        </div>
      )}
    </div>
  )
}

function MonthsChart({ listening, log }) {
  const [handlers, tip] = useTip()
  const { months, gap, timeZone } = listening
  const format = monthFormat(timeZone)
  const n = months.length
  const max = Math.max(1, ...months.map(m => m.plays))
  const peakIndex = months.findIndex(m => m.plays === max)
  const index = key => months.findIndex(m => m.month === key)
  const first = months.find(m => m.plays > 0)
  const showGap = gap && gap.days >= 60
  const gapFrom = showGap ? index(monthOf(format, gap.from)) : -1
  const gapTo = showGap ? index(monthOf(format, gap.to)) : -1
  const logged = (log || []).filter(e => e.listenedOn).sort((a, b) => b.listenedOn.localeCompare(a.listenedOn))[0]
  const pinIndex = logged ? index(logged.listenedOn.slice(0, 7)) : -1
  const pinDate = logged && new Date(...logged.listenedOn.split('-').map((v, i) => Number(v) - (i === 1 ? 1 : 0)))

  const headline = [
    <>You found it in <b>{monthName(first.month)}</b></>,
    listening.total > 1 && max > 1 && <>played it most in <b>{monthName(months[peakIndex].month)}</b></>,
    showGap && <>once went <b>{gap.days.toLocaleString()} days</b> without it</>,
  ].filter(Boolean)

  return (
    <figure className="chart" {...handlers}>
      <figcaption>
        <span className="chart-label">Month by month</span>
        <p className="chart-headline">
          {headline.map((part, i) => <span key={i}>{i > 0 && (i === headline.length - 1 ? ', and ' : ', ')}{part}</span>)}.
        </p>
        <span className="chart-src">Plays per month from Last.fm{logged ? ' · your latest log entry pinned' : ''}</span>
      </figcaption>
      <div className="plot plot--months">
        <div className="cols" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
          {months.map((m, i) => (
            <span key={m.month} className={i === peakIndex && max > 1 ? 'is-hot' : 'is-t2'} data-tip={`${monthName(m.month)}: ${plural(m.plays, 'play')}`}>
              {m.plays > 0 && <i style={{ height: `${(m.plays / max) * 100}%` }} />}
            </span>
          ))}
          {max > 1 && (
            <div className={`chart-note${peakIndex / n > 0.6 ? ' chart-note--r' : ''}`} style={{ left: peakIndex / n > 0.6 ? `calc(${pct(peakIndex, n)} - 8px)` : `calc(${pct(peakIndex, n)} + 8px)`, top: -2 }}>
              {monthName(months[peakIndex].month)} · {plural(max, 'play')}
            </div>
          )}
          {showGap && gapFrom >= 0 && gapTo > gapFrom && (
            <>
              <div className="gapline" style={{ left: `${(gapFrom / n) * 100}%`, width: `${((gapTo - gapFrom + 1) / n) * 100}%` }} />
              <div className="chart-note chart-note--gap" style={{ left: `${(((gapFrom + gapTo + 1) / 2) / n) * 100}%` }}>{gap.days.toLocaleString()} days</div>
            </>
          )}
          {pinIndex >= 0 && (
            <div className={`chart-pin${pinIndex / n > 0.7 ? '' : ' chart-pin--l'}`} style={{ left: pct(pinIndex, n) }}>
              <em>Logged {pinDate.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}{logged.rating != null ? ` · ${Number(logged.rating).toFixed(1).replace(/\.0$/, '')}` : ''}</em>
            </div>
          )}
        </div>
        <div className="xax" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }} aria-hidden="true">
          {months.map((m, i) => ((m.month.endsWith('-01') && i > 0) || i === 0) && (
            // The first year's label is dropped when the next January sits too close to it.
            <span key={m.month} className={i === 0 && months.slice(1, 6).some(x => x.month.endsWith('-01')) ? 'xax-skip' : ''} style={{ gridColumn: i + 1 }}>{m.month.slice(0, 4)}</span>
          ))}
        </div>
      </div>
      <TableView head={['Month', 'Plays']} rows={months.filter(m => m.plays > 0).map(m => [monthName(m.month), m.plays])} />
      {tip}
    </figure>
  )
}

const BUCKETS = [
  { id: 'late', from: 22, to: 3, name: 'A late-night record', range: 'between 10 pm and 3 am' },
  { id: 'small', from: 3, to: 6, name: 'A small-hours record', range: 'between 3 and 6 am' },
  { id: 'morning', from: 6, to: 12, name: 'A morning record', range: 'between 6 am and noon' },
  { id: 'afternoon', from: 12, to: 18, name: 'An afternoon record', range: 'between noon and 6 pm' },
  { id: 'evening', from: 18, to: 22, name: 'An evening record', range: 'between 6 and 10 pm' },
]
const inBucket = (b, h) => (b.from < b.to ? h >= b.from && h < b.to : h >= b.from || h < b.to)
const hourName = h => (h === 0 ? 'midnight' : h === 12 ? 'noon' : h < 12 ? `${h} am` : `${h - 12} pm`)
const hourShort = h => (h === 0 ? '12a' : h === 12 ? '12p' : h < 12 ? `${h}a` : `${h - 12}p`)
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const WEEKDAY_PLURAL = ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays']

function HoursChart({ listening }) {
  const [handlers, tip] = useTip()
  const { hours, weekdays, total, timeZone } = listening
  // The axis starts at 6 am, so a late-night run stays in one piece.
  const order = Array.from({ length: 24 }, (_, i) => (i + 6) % 24)
  const counts = BUCKETS.map(b => hours.reduce((sum, n, h) => sum + (inBucket(b, h) ? n : 0), 0))
  const top = counts.indexOf(Math.max(...counts))
  const bucket = BUCKETS[top]
  const share = counts[top] / total
  const max = Math.max(1, ...hours)
  const bandStart = order.findIndex(h => inBucket(bucket, h))
  const bandLength = order.filter(h => inBucket(bucket, h)).length
  const wkMax = Math.max(...weekdays)
  const wkTop = weekdays.indexOf(wkMax)
  const zoneName = timeZone === 'UTC' ? 'UTC' : `${timeZone.split('/').pop().replace(/_/g, ' ')} time`

  return (
    <figure className="chart" {...handlers}>
      <figcaption>
        <span className="chart-label">When you play it</span>
        <p className="chart-headline">
          {share >= 0.4 ? <>{bucket.name}: </> : <>No set time, but mostly </>}
          <b>{counts[top]} of {total}</b> plays {bucket.range}.
        </p>
      </figcaption>
      <div className="plot">
        <div className="cols cols--hours" style={{ gridTemplateColumns: 'repeat(24, minmax(0, 1fr))' }}>
          <div className="band" style={{ left: `${(bandStart / 24) * 100}%`, width: `${(bandLength / 24) * 100}%` }} />
          {order.map(h => (
            <span key={h} className={inBucket(bucket, h) ? 'is-hot' : ''} data-tip={`${hourName(h)} to ${hourName((h + 1) % 24)}: ${plural(hours[h], 'play')}`}>
              {hours[h] > 0 && <i style={{ height: `${(hours[h] / max) * 100}%` }} />}
            </span>
          ))}
        </div>
        <div className="xax" style={{ gridTemplateColumns: 'repeat(24, minmax(0, 1fr))' }} aria-hidden="true">
          {order.map((h, i) => [6, 12, 18, 0].includes(h) && <span key={h} style={{ gridColumn: i + 1 }}>{hourShort(h)}</span>)}
        </div>
      </div>
      <div className="wk" aria-hidden="true">
        {weekdays.map((n, i) => (
          <span key={i} className={n === wkMax && n > 0 ? 'is-hot' : ''} data-tip={`${WEEKDAY_PLURAL[i]}: ${plural(n, 'play')}`}>
            <i style={{ '--w': `${(n / Math.max(1, wkMax)) * 100}%` }} />{WEEKDAYS[i]}
          </span>
        ))}
      </div>
      <span className="chart-src">{wkMax > 0 && `${WEEKDAY_PLURAL[wkTop]} most (${wkMax}). `}{zoneName}.</span>
      <TableView
        head={['When', 'Plays']}
        rows={[
          ...order.filter(h => hours[h] > 0).map(h => [`${hourName(h)} to ${hourName((h + 1) % 24)}`, hours[h]]),
          ...weekdays.map((n, i) => [WEEKDAY_PLURAL[i], n]),
        ]}
      />
      {tip}
    </figure>
  )
}

function SittingsChart({ listening, trackCount }) {
  const [handlers, tip] = useTip()
  const { sittings } = listening
  const shown = sittings.recent
  const n = shown.length
  const full = trackCount || Math.max(1, ...shown.map(s => s.tracks))
  const when = d => new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
  const longestIndex = sittings.longest ? shown.findIndex(s => s.startedAt === sittings.longest.startedAt) : -1
  const firstYear = n ? new Date(shown[0].startedAt).getFullYear() : null
  const lastYear = n ? new Date(shown[n - 1].startedAt).getFullYear() : null

  let headline
  if (sittings.whole > 0) {
    headline = <>You play it whole: <b>{sittings.whole} of your {sittings.total}</b> sittings covered most of the album.</>
  } else if (sittings.single / sittings.total >= 0.75) {
    headline = <>One track at a time: <b>{sittings.single} of your {sittings.total}</b> sittings were a single song.</>
  } else {
    headline = <>In pieces: your longest sitting was <b>{plural(sittings.longest.tracks, 'track')}</b> of {full}.</>
  }

  return (
    <figure className="chart" {...handlers}>
      <figcaption>
        <span className="chart-label">How you play it</span>
        <p className="chart-headline">{headline}</p>
      </figcaption>
      <div className="plot plot--sittings">
        <div className="cols" style={{ gridTemplateColumns: `repeat(${Math.max(n, 12)}, minmax(0, 1fr))` }}>
          <div className="ref"><em>the whole album · {plural(full, 'track')}</em></div>
          {shown.map(s => (
            <span key={s.startedAt} className={s.tracks > 1 ? 'is-hot' : 'is-t2'} data-tip={`${when(s.startedAt)}: ${plural(s.tracks, 'track')}${s.plays > s.tracks ? `, ${s.plays} plays` : ''}`}>
              <i style={{ height: `${Math.max(3, Math.min(100, (s.tracks / full) * 100))}%` }} />
            </span>
          ))}
          {longestIndex >= 0 && sittings.longest.tracks > 1 && (
            <div className={`chart-note${longestIndex / Math.max(n, 12) > 0.55 ? ' chart-note--r' : ''}`}
              style={{ left: `calc(${pct(longestIndex, Math.max(n, 12))} ${longestIndex / Math.max(n, 12) > 0.55 ? '-' : '+'} 10px)`, bottom: `calc(${Math.min(100, (sittings.longest.tracks / full) * 100)}% + 4px)` }}>
              {plural(sittings.longest.tracks, 'track')}<small>{when(sittings.longest.startedAt)}</small>
            </div>
          )}
        </div>
        {n > 1 && (
          <div className="xax xax--ends" aria-hidden="true"><span>{firstYear}</span>{lastYear !== firstYear && <span>{lastYear}</span>}</div>
        )}
      </div>
      <span className="chart-src">
        A sitting is plays less than 30 minutes apart{sittings.total > n ? `; the latest ${n} of ${sittings.total} shown` : ''}.
        {sittings.whole === 0 && ' Last.fm has never seen you play it start to finish.'}
      </span>
      <TableView head={['Sitting', 'Tracks', 'Plays']} rows={shown.map(s => [when(s.startedAt), s.tracks, s.plays])} />
      {tip}
    </figure>
  )
}

export default ListeningCharts
