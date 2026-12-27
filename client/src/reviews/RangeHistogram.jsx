import { useRef, useState } from 'react'

// Bars along a scale, with two handles to pick a range of it: ratings in
// halves, or release years. Two native range inputs lie over the bars, so
// arrow keys and screen readers work; clicking a bar picks just that value
// (again to let go). Bars inside the range print in the second ink.
//
// counts[i] is for the value min + i * step. low / high: the range (null for
// the end of the scale). onChange(low, high, { replace }): replace while you
// drag or hold a key, so history keeps one step per change. format: a value
// as text. children: marks drawn over the bars (avg, median).
function RangeHistogram({ counts, min, max, step = 1, low, high, onChange, format = String, label, unit = 'albums', children }) {
  const lo = low ?? min
  const hi = high ?? max
  const [draft, setDraft] = useState(null) // [lo, hi] while dragging
  const lastChange = useRef(0)
  const [dlo, dhi] = draft ?? [lo, hi]
  const peak = Math.max(1, ...counts)
  const valueAt = i => Math.round((min + i * step) * 1000) / 1000
  const narrowed = dlo > min || dhi < max

  // when: the event's timeStamp; 0 for a step of its own.
  function commit(nextLo, nextHi, when = 0) {
    const replace = when > 0 && when - lastChange.current < 800
    lastChange.current = when
    onChange(nextLo <= min ? null : nextLo, nextHi >= max ? null : nextHi, { replace })
  }

  function move(which, event) {
    const v = Number(event.target.value)
    const next = which === 'lo' ? [Math.min(v, dhi), dhi] : [dlo, Math.max(v, dlo)]
    setDraft(next)
    commit(...next, event.timeStamp || 1)
  }

  function pickBar(v) {
    if (dlo === v && dhi === v) commit(min, max)
    else commit(v, v)
  }

  // Where along the track a value sits, 0–100%.
  const at = v => ((v - min) / (max - min || 1)) * 100
  // With both handles at the top, the low one has to be the one you grab.
  const lowOnTop = dlo > (min + max) / 2

  return (
    <div className={`range-hist${narrowed ? ' is-narrowed' : ''}`}>
      <div className="range-hist-bars" style={{ gridTemplateColumns: `repeat(${counts.length}, minmax(0, 1fr))` }}>
        {counts.map((n, i) => {
          const v = valueAt(i)
          const inside = v >= dlo && v <= dhi
          return (
            <button key={i} type="button" tabIndex={-1} className={`range-hist-bar${inside ? ' is-in' : ''}`}
              title={`${format(v)}: ${n.toLocaleString()} ${unit}`} aria-hidden="true" onClick={() => pickBar(v)}>
              <span style={{ height: n ? `${Math.max(6, (n / peak) * 100)}%` : 0 }} />
            </button>
          )
        })}
        {children}
      </div>
      <div className="range-hist-track" onPointerUp={() => setDraft(null)} onKeyUp={() => setDraft(null)} onBlur={() => setDraft(null)}>
        <span className="range-hist-fill" style={{ left: `${at(dlo)}%`, right: `${100 - at(dhi)}%` }} />
        <input type="range" min={min} max={max} step={step} value={dlo} className={lowOnTop ? 'is-top' : ''}
          aria-label={`${label}: from`} aria-valuetext={format(dlo)} onChange={e => move('lo', e)} />
        <input type="range" min={min} max={max} step={step} value={dhi}
          aria-label={`${label}: to`} aria-valuetext={format(dhi)} onChange={e => move('hi', e)} />
      </div>
      <div className="range-hist-axis">
        <span>{format(min)}</span>
        <output className="range-hist-value" aria-live="polite">
          {narrowed ? (dlo === dhi ? format(dlo) : `${format(dlo)} – ${format(dhi)}`) : 'Any'}
        </output>
        <span>{format(max)}</span>
      </div>
    </div>
  )
}

export default RangeHistogram
