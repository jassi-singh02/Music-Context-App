import { useRef, useState } from 'react'
import { monthKey, monthLong } from './reviewFilters'
import Icon from '../icons'

const LETTERS = Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleDateString(undefined, { month: 'narrow' }))

// How dark a month prints: 0 for none, then four steps up to the busiest.
const level = (n, peak) => (n === 0 ? 0 : Math.min(4, Math.ceil((n / peak) * 4)))

// When you listened, as a calendar: a row per year (newest first), a cell a
// month, shaded by listens. Click a month; shift-click another for the span
// between (on a touch screen, tap one month, then another); click a year
// for all of it; click the one picked to let go. Arrow keys move between
// months, Enter picks (shift+Enter extends).
//
// rows: [{ year, counts: 12 }] (monthCounts). from / to: 'YYYY-MM' or null.
// onChange(from, to): null, null for any time.
function MonthCalendar({ rows, from, to, onChange, label = 'When you listened' }) {
  const [anchor, setAnchor] = useState(null)
  const [focus, setFocus] = useState(null) // the month that takes Tab
  const grid = useRef(null)
  const peak = Math.max(1, ...rows.flatMap(r => r.counts))
  const keys = rows.flatMap(r => r.counts.map((_, i) => monthKey(r.year, i)))
  const tabStop = focus && keys.includes(focus) ? focus : (from && keys.includes(from) ? from : keys.find(k => {
    const [y, m] = k.split('-').map(Number)
    return rows.find(r => r.year === y).counts[m - 1] > 0
  }) ?? keys[0])

  if (rows.length === 0) return <p className="stats-empty">Nothing logged yet.</p>

  function pick(key, extend) {
    const start = extend ? (anchor ?? from) : null
    if (start) {
      const [a, b] = [start, key].sort()
      onChange(a, b)
      return
    }
    setAnchor(key)
    if (from === key && to === key) onChange(null, null)
    else onChange(key, key)
  }

  function pickYear(year) {
    const [a, b] = [monthKey(year, 0), monthKey(year, 11)]
    setAnchor(null)
    if (from === a && to === b) onChange(null, null)
    else onChange(a, b)
  }

  function onKeyDown(event, key) {
    const [y, m] = key.split('-').map(Number)
    const moves = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [1, 0], ArrowDown: [-1, 0], Home: [0, 1 - m], End: [0, 12 - m] }
    const move = moves[event.key]
    if (!move) return
    event.preventDefault()
    let year = y + move[0]
    let month = m + move[1]
    if (month < 1) { month = 12; year -= 1 }
    if (month > 12) { month = 1; year += 1 }
    const next = monthKey(year, month - 1)
    if (!keys.includes(next)) return
    setFocus(next)
    grid.current?.querySelector(`[data-month="${next}"]`)?.focus()
  }

  const inSpan = key => from && key >= from && key <= (to ?? from)

  return (
    <div className="month-cal" role="group" aria-label={label}>
      <div className="month-cal-grid" ref={grid}>
        <span aria-hidden="true" />
        {LETTERS.map((l, i) => <span key={i} className="month-cal-letter" aria-hidden="true">{l}</span>)}
        {rows.map(({ year, counts }) => {
          const total = counts.reduce((a, b) => a + b, 0)
          const wholeYear = from === monthKey(year, 0) && to === monthKey(year, 11)
          return (
            <div className="month-cal-row" key={year}>
              <button type="button" className={`month-cal-year${wholeYear ? ' is-on' : ''}`} aria-pressed={wholeYear}
                aria-label={`All of ${year}: ${total} ${total === 1 ? 'listen' : 'listens'}`} onClick={() => pickYear(year)}>
                {year}
              </button>
              {counts.map((n, i) => {
                const key = monthKey(year, i)
                const on = inSpan(key)
                const edge = on && (key === from || key === to)
                return (
                  <button key={key} type="button" data-month={key} tabIndex={key === tabStop ? 0 : -1}
                    className={`month-cal-cell lvl-${level(n, peak)}${on ? ' is-on' : ''}${edge ? ' is-edge' : ''}`}
                    aria-pressed={Boolean(on)} aria-label={`${monthLong(key)}: ${n} ${n === 1 ? 'listen' : 'listens'}`}
                    title={`${monthLong(key)}: ${n}`}
                    onFocus={() => setFocus(key)}
                    onClick={e => pick(key, e.shiftKey || (e.nativeEvent.pointerType === 'touch' && from && from === to && from !== key))}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); pick(key, true) }
                      else onKeyDown(e, key)
                    }} />
                )
              })}
            </div>
          )
        })}
      </div>
      <p className="month-cal-foot">
        <span className="month-cal-hint month-cal-hint--mouse">Shift-click to pick a span</span>
        <span className="month-cal-hint month-cal-hint--touch">Tap two months to pick a span</span>
        {from && (
          <button type="button" className="k-ghost" onClick={() => { setAnchor(null); onChange(null, null) }}>
            <Icon name="close" size={12} />Any time
          </button>
        )}
      </p>
    </div>
  )
}

export default MonthCalendar
