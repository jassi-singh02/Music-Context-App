import { useState } from 'react'
import { formatRating } from './shelf'
import Icon from './icons'

// 0.5–10 in half steps, optional. Slider with a fine pointer; a decimal-keypad
// text field on touch screens.
const coarsePointer = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches

function isValid(value) {
  return value >= 0.5 && value <= 10 && value * 2 === Math.trunc(value * 2)
}

function RatingInput({ id, value, onChange }) {
  const [text, setText] = useState(value === null ? '' : String(value))
  const [error, setError] = useState('')

  if (coarsePointer) {
    return (
      <div className="rating-input">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          className="text-input rating-text"
          placeholder="e.g. 7.5"
          value={text}
          aria-invalid={error ? 'true' : undefined}
          onChange={e => {
            const next = e.target.value.replace(',', '.')
            setText(next)
            if (next.trim() === '') {
              setError('')
              onChange(null)
              return
            }
            const n = Number(next)
            if (isValid(n)) {
              setError('')
              onChange(n)
            } else {
              setError('0.5 to 10, in halves')
              onChange(undefined) // signals invalid to the form
            }
          }}
        />
        <span className="rating-scale">/ 10</span>
        {error && <span className="field-error">{error}</span>}
      </div>
    )
  }

  return (
    <div className="rating-input">
      <input
        id={id}
        type="range"
        min="0.5"
        max="10"
        step="0.5"
        className={`rating-slider${value === null ? ' rating-slider--empty' : ''}`}
        value={value ?? 5}
        aria-valuetext={value === null ? 'No rating' : `${formatRating(value)} out of 10`}
        onChange={e => onChange(Number(e.target.value))}
      />
      <span className="rating-value">{value === null ? 'No rating' : `${formatRating(value)} / 10`}</span>
      {value !== null && (
        <button type="button" className="k-tool k-tool--sm k-tool--quiet" onClick={() => onChange(null)}>
          <Icon name="close" size={13} />Clear
        </button>
      )}
    </div>
  )
}

export default RatingInput
