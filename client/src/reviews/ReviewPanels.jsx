import { useEffect, useMemo, useRef, useState } from 'react'
import { ColumnPanel } from '../collection/ListHeader'
import { formatRating } from '../shelf'
import MonthCalendar from './MonthCalendar'
import RangeHistogram from './RangeHistogram'
import {
  RATING_MIN, RATING_MAX, applyFilters, artistOptions, monthCounts, ratingCounts, ratingNarrowed, releaseSpan, yearCounts,
} from './reviewFilters'

// The filter panels, used by the column headers and by the phone's Filters
// sheet. Each takes all the entries, the filters f and update(patch, opts),
// and counts what picking something would show given the other filters.

export function DatePanel({ all, f, update }) {
  const rows = useMemo(() => monthCounts(applyFilters(all, f, 'date')), [all, f])
  // Keep every year of the diary in the calendar, even ones the other filters empty.
  const full = useMemo(() => {
    const years = monthCounts(all).map(r => r.year)
    return years.map(year => rows.find(r => r.year === year) ?? { year, counts: Array(12).fill(0) })
  }, [all, rows])
  return <MonthCalendar rows={full} from={f.from} to={f.to} onChange={(from, to) => update({ from, to })} />
}

export function RatingPanel({ all, f, update }) {
  const { counts, unrated } = useMemo(() => ratingCounts(applyFilters(all, f, 'rating')), [all, f])
  return (
    <div className="panel-stack">
      <RangeHistogram counts={counts} min={RATING_MIN} max={RATING_MAX} step={0.5} low={f.rmin} high={f.rmax}
        label="Your rating" unit="entries" format={formatRating}
        onChange={(rmin, rmax, opts) => update({ rmin, rmax }, opts)} />
      {ratingNarrowed(f) && (
        <label className="check">
          <input type="checkbox" checked={f.unrated} onChange={e => update({ unrated: e.target.checked })} />
          Include unrated <span className="filter-row-count">{unrated.toLocaleString()}</span>
        </label>
      )}
    </div>
  )
}

export function ReleasedPanel({ all, f, update }) {
  const span = useMemo(() => releaseSpan(all), [all])
  const counts = useMemo(() => (span ? yearCounts(applyFilters(all, f, 'released'), span[0], span[1]) : []), [all, f, span])
  if (!span) return <p className="filter-none">No release years known.</p>
  return (
    <RangeHistogram counts={counts} min={span[0]} max={span[1]} low={f.rel?.[0] ?? null} high={f.rel?.[1] ?? null}
      label="Released" unit="entries"
      onChange={(lo, hi, opts) => update({ rel: lo === null && hi === null ? null : [lo ?? span[0], hi ?? span[1]] }, opts)} />
  )
}

const ARTIST = { key: 'artist', label: 'Artist' }

export function ArtistPanel({ all, f, update, autoFocus = true }) {
  const options = useMemo(() => artistOptions(all, applyFilters(all, f, 'artist')), [all, f])
  const toggle = (_, name) => update({ artists: f.artists.includes(name) ? f.artists.filter(a => a !== name) : [...f.artists, name] })
  return (
    <ColumnPanel facet={ARTIST} options={options} selected={f.artists} onToggle={toggle} onClear={() => update({ artists: [] })}
      autoFocus={autoFocus} />
  )
}

export function TitlePanel({ f, update, autoFocus = true }) {
  return (
    <DebouncedText value={f.title} onCommit={title => update({ title }, { replace: true })} className="column-find"
      placeholder="Album title has…" label="Album title has" autoFocus={autoFocus} />
  )
}

// A text box whose value lives in the address: typing waits a moment before
// it filters (replacing the history step), and Back or Forward put the
// address's value back in the box.
export function DebouncedText({ value, onCommit, label, autoFocus = false, ...input }) {
  const [text, setText] = useState(value)
  const [shown, setShown] = useState(value)
  const ref = useRef(null)
  if (value !== shown) {
    setShown(value)
    if (text.trim() !== value) setText(value)
  }
  useEffect(() => {
    if (text.trim() === value) return undefined
    const timer = setTimeout(() => onCommit(text.trim()), 250)
    return () => clearTimeout(timer)
  })
  useEffect(() => { if (autoFocus) ref.current?.focus() }, [autoFocus])
  return (
    <input ref={ref} type="search" value={text} aria-label={label} maxLength={100} autoComplete="off"
      onChange={e => setText(e.target.value)} {...input} />
  )
}
