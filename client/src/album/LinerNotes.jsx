import { useEffect, useId, useRef } from 'react'
import Icon, { CloseButton } from '../icons'
import { compact, guestList, lastListened, daysAgo, agoText, newStyles, shortLabel } from './facts'

// The side column, printed like the back of a record sleeve: a label band
// (label and catalogue number), then numbered sections split by perforated
// tear lines: when you last listened, the record's credits with its chart
// peak and certification, and how the world plays and collects it. Every
// fact here appears nowhere else on the page. Housekeeping (source, Last.fm
// sync, plays fixes) sits in a shaded footer; children render there.
// On phones the card opens in a sheet (inSheet): the sleeve strip above the
// tabs already says when you last listened, so that section stays out.
function LinerNotes({ album, entry, archived, writeups, discogs, everyone, listening, genres, onLog, inSheet, children, after }) {
  const catalogue = discogs?.catalogue || null
  const labelName = shortLabel(writeups?.label || catalogue?.name)
  const sections = [
    !inSheet && lastSection({ entry, listening, archived, onLog }),
    ...laterSections({ album, writeups, discogs, everyone, genres }),
  ].filter(Boolean)
  const numbers = ['A1', 'A2', 'B1', 'B2']
  const Wrap = inSheet ? 'div' : 'aside'

  return (
    <Wrap className="album-aside" aria-label={inSheet ? undefined : 'Liner notes'}>
      <div className="liner-card">
        {labelName && (
          <p className="liner-band">
            <span><span className="liner-rpm" aria-hidden="true" />{labelName}</span>
            {catalogue?.catno && <span className="liner-cat">{catalogue.catno}</span>}
          </p>
        )}
        {sections.map((s, i) => (
          <div key={s.key}>
            {i > 0 && <div className="perf" aria-hidden="true" />}
            <section className="liner-sec" aria-labelledby={`liner-${s.key}`}>
              <h3 className="liner-tab" id={`liner-${s.key}`}><b aria-hidden="true">{numbers[i]}</b>{s.title}</h3>
              {s.body}
            </section>
          </div>
        ))}
        {children && <div className="liner-foot">{children}</div>}
      </div>
      {after}
    </Wrap>
  )
}

// The sections after Last listened: the record, and out in the world.
function laterSections({ album, writeups, discogs, everyone, genres }) {
  return [
    recordSection({ album, record: writeups?.record || null, discogs, genres }),
    worldSection({ discogs, everyone }),
  ].filter(Boolean)
}

// Phones only: one strip above the tabs in place of the side column. It says
// when you last listened, and opens the rest of the liner notes in a sheet.
// With nothing more to show (not in the Collection, no credits, no counts)
// it is a plain line, not a button.
export function SleeveStrip({ album, entry, writeups, discogs, everyone, listening, genres, onOpen }) {
  const last = lastListened(entry?.lastListenedOn, listening?.lastPlayedAt)
  const contents = laterSections({ album, writeups, discogs, everyone, genres }).map(s => s.title)
  const canOpen = Boolean(entry) || contents.length > 0
  if (!last && !entry && !canOpen) return null
  const heard = Boolean(last || entry)

  const body = (
    <>
      {last && (
        <span className="date-block date-block--sm" aria-hidden="true">
          <span className="date-mo">{last.date.toLocaleDateString(undefined, { month: 'short' })}</span>
          <span className="date-d">{last.date.getDate()}</span>
        </span>
      )}
      <span className="strip-text">
        <span className="strip-label">{heard ? 'Last listened' : 'Liner notes'}</span>
        <span className="strip-main">
          {last ? (
            <>
              <span className="visually-hidden">{last.date.toLocaleDateString(undefined, { dateStyle: 'long' })}: </span>
              <b>{agoText(daysAgo(last.date))}</b>, {last.from === 'log' ? 'from your log' : 'on Last.fm'}
            </>
          ) : heard ? 'Not played or logged yet' : contents.join(' · ')}
        </span>
        {last?.other && (
          <span className="strip-sub">
            {last.other.from === 'log' ? 'Last logged' : 'Last.fm last heard it'}{' '}
            {last.other.date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(last.other.date.getFullYear() !== last.date.getFullYear() ? { year: 'numeric' } : {}) })}
          </span>
        )}
      </span>
      {canOpen && (
        <span className="strip-pill">{heard ? 'Liner notes' : 'Open'}<Icon name="chevron" size={12} /></span>
      )}
    </>
  )

  const className = `sleeve-strip${last ? '' : ' sleeve-strip--undated'}`
  return canOpen
    ? <button type="button" className={className} aria-haspopup="dialog" onClick={onOpen}>{body}</button>
    : <p className={className}>{body}</p>
}

// The bottom sheet the strip opens: a modal dialog, closed by its ×, Escape,
// or a tap on the dimmed page behind it. Focus goes back to the strip.
export function LinerSheet({ album, onClose, children }) {
  const dialog = useRef(null)
  const id = useId()

  useEffect(() => {
    const el = dialog.current
    el.showModal()
    return () => { if (el.open) el.close() }
  }, [])

  return (
    <dialog ref={dialog} className="liner-sheet" aria-labelledby={`${id}-title`} onClose={onClose}
      onClick={e => { if (e.target === dialog.current) dialog.current.close() }}>
      <div className="sheet-head">
        <span className="sheet-grip" aria-hidden="true" />
        <div>
          <h2 className="sheet-title" id={`${id}-title`}>Liner notes</h2>
          <p className="sheet-sub">{album.title} · {album.artist}</p>
        </div>
        <CloseButton onClick={() => dialog.current.close()} />
      </div>
      <div className="sheet-body">{children}</div>
    </dialog>
  )
}

function lastSection({ entry, listening, archived, onLog }) {
  const last = lastListened(entry?.lastListenedOn, listening?.lastPlayedAt)
  if (!last && !entry) return null
  const canLog = entry && !archived && onLog
  return {
    key: 'last',
    title: 'Last listened',
    body: (
      <>
        {last ? (
          <div className="stub">
            <span className="date-block" aria-hidden="true">
              <span className="date-mo">{last.date.toLocaleDateString(undefined, { month: 'short' })}</span>
              <span className="date-d">{last.date.getDate()}</span>
              <span className="date-y">{last.date.getFullYear()}</span>
            </span>
            <p>
              <span className="visually-hidden">{last.date.toLocaleDateString(undefined, { dateStyle: 'long' })}: </span>
              <b>{agoText(daysAgo(last.date))}</b>, {last.from === 'log' ? 'from your log' : 'on Last.fm'}
              {last.other && (
                <><br />{last.other.from === 'log' ? 'Last logged' : 'Last.fm last heard it'}{' '}
                  {last.other.date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(last.other.date.getFullYear() !== last.date.getFullYear() ? { year: 'numeric' } : {}) })}</>
              )}
            </p>
          </div>
        ) : (
          <p className="liner-empty">Not played or logged yet.</p>
        )}
        {canLog && (
          <button type="button" className="k-tool k-tool--sm liner-log" onClick={onLog}>
            <Icon name="plus" size={14} />Log a listen
          </button>
        )}
      </>
    ),
  }
}

const AWARD_TONE = { Diamond: 'diamond', Platinum: 'platinum', Gold: 'gold', Silver: 'silver' }
const AWARD_RANK = { Silver: 1, Gold: 2, Platinum: 3, Diamond: 4 }

// "US and UK", "US, UK and Canada".
function joinPlaces(names) {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}
const SHORT_REGION = { 'United States': 'US', 'United Kingdom': 'UK' }

function recordSection({ album, record, discogs, genres }) {
  const guests = guestList(album.tracklist)
  const sleeve = discogs?.sleeve || []
  const styles = newStyles(discogs?.styles, genres)
  const rows = []
  if (record?.recorded || record?.studios?.length) {
    rows.push(['pin', 'Recorded', (
      <>
        {record.recorded && <span className="cr-year">{record.recorded}</span>}
        {record.studios?.length > 0 && (
          <ul className="cr-studios">
            {record.studios.map(s => <li key={s.name}><b>{s.name}</b>{s.place && <span>{s.place}</span>}</li>)}
          </ul>
        )}
      </>
    )])
  }
  if (record?.producers?.length) {
    rows.push(['knob', 'Produced by', <span className="cr-names">{record.producers.map(p => <span key={p}>{p}</span>)}</span>])
  }
  if (guests.length) {
    rows.push(['mic', 'Guests', (
      <ul className="cr-guests">
        {guests.map(g => (
          <li key={g.name}>{g.name}<i aria-label={`track${g.tracks.length > 1 ? 's' : ''} ${g.tracks.join(' and ')}`}>{g.tracks.join(' · ')}</i></li>
        ))}
      </ul>
    )])
  }
  if (sleeve.length) {
    rows.push(['frame', 'Sleeve', (
      <dl className="cr-sleeve">
        {sleeve.map(c => <div key={`${c.role}|${c.name}`}><dt>{c.role}</dt><dd>{c.name}</dd></div>)}
      </dl>
    )])
  }
  if (styles.length) {
    rows.push(['tag', 'Styles', <ul className="cr-styles" aria-label="Discogs styles">{styles.slice(0, 5).map(s => <li key={s} className="ticket">{s}</li>)}</ul>])
  }

  const peak = chartPeak(record?.charts, album.country)
  const cert = topCertification(record?.certifications)
  if (rows.length === 0 && !peak && !cert) return null
  const sources = [record && 'Wikipedia (CC BY-SA)', (sleeve.length || styles.length) && 'Discogs', guests.length && 'the tracklist'].filter(Boolean)

  return {
    key: 'record',
    title: 'The record',
    body: (
      <>
        {rows.length > 0 && (
          <dl className="cr">
            {rows.map(([icon, label, body]) => (
              <div key={label} className="cr-row">
                <span className="cr-icon" aria-hidden="true"><Icon name={icon} size={14} /></span>
                <div>
                  <dt>{label}</dt>
                  <dd>{body}</dd>
                </div>
              </div>
            ))}
          </dl>
        )}
        {(peak || cert) && (
          <div className="miles">
            {peak && (
              <div className="mile" title={record.charts.map(c => `${c.chart}: #${c.peak}`).join('\n')}>
                <span className="mile-label">Chart peak</span>
                <b className="mile-big"><small>#</small>{peak.shown.peak}</b>
                <span className="mile-sub">{peak.shown.chart}{peak.best !== peak.shown && <><br />best #{peak.best.peak} in {peak.best.country === 'GB' ? 'the UK' : peak.best.country === 'US' ? 'the US' : peak.best.chart.replace(/ Albums.*$/, '')}</>}</span>
              </div>
            )}
            {cert && (
              <div className="mile" title={record.certifications.map(c => `${c.region}: ${c.multiplier > 1 ? `${c.multiplier}× ` : ''}${c.award}`).join('\n')}>
                <span className="mile-label">Certified</span>
                <div className="cert">
                  <span className={`cert-disc cert-disc--${AWARD_TONE[cert.award] || 'gold'}`} aria-hidden="true" />
                  <div>
                    <strong className={`cert-award cert-award--${AWARD_TONE[cert.award] || 'gold'}`}>{cert.multiplier > 1 ? `${cert.multiplier}× ` : ''}{cert.award}</strong>
                    <span className="mile-sub">{cert.places}</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
        {sources.length > 0 && <p className="liner-credit">From {joinPlaces(sources)}</p>}
      </>
    ),
  }
}

// The album's home chart when it charted there, else its best peak.
function chartPeak(charts, country) {
  if (!charts?.length) return null
  const best = charts[0]
  const home = charts.find(c => c.country === country)
  return { shown: home || best, best, count: charts.length }
}

// The highest award, and every place that gave it.
function topCertification(certs) {
  if (!certs?.length) return null
  const top = certs[0]
  const same = certs.filter(c => c.award === top.award && c.multiplier === top.multiplier && c.region)
  const names = same.map(c => SHORT_REGION[c.region] || c.region)
  const more = certs.length - same.length
  return {
    award: top.award,
    multiplier: top.multiplier,
    rank: AWARD_RANK[top.award] || 0,
    places: `${joinPlaces(names.slice(0, 3))}${names.length > 3 ? ` +${names.length - 3}` : ''}${more > 0 ? ` · ${more} more` : ''}`,
  }
}

function worldSection({ discogs, everyone }) {
  const rows = []
  if (discogs?.community) {
    rows.push(
      <a key="d" className="wrow" href={discogs.url} target="_blank" rel="noopener noreferrer">
        <span className="site-mark" aria-hidden="true">D</span>
        <span>
          <b>{discogs.community.have.toLocaleString()}<small>own it</small></b>
          <span className="wrow-sub">{discogs.community.want.toLocaleString()} more want it on Discogs<span className="visually-hidden"> (opens Discogs)</span></span>
        </span>
      </a>,
    )
  }
  if (everyone?.listeners != null) {
    rows.push(
      <div key="fm" className="wrow">
        <span className="site-mark" aria-hidden="true">fm</span>
        <span>
          <b>{compact(everyone.listeners)}<small>listeners</small></b>
          <span className="wrow-sub">{compact(everyone.playcount)} plays on Last.fm</span>
        </span>
      </div>,
    )
  }
  if (rows.length === 0) return null
  return { key: 'world', title: 'Out in the world', body: <div className="wrows">{rows}</div> }
}

export default LinerNotes
