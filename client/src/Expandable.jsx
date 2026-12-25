import { useState } from 'react'
import Icon from './icons'

// Long text, cut to its first paragraph with a fade and a "Read more" chevron
// (links decision 9): Wikipedia text, the artist's story, long log notes.
// lead: the opening paragraph gets a drop cap (the Context story).
// paraClass: the class each paragraph takes (notes-prose by default).
// wholeIfShort: a short text shows whole however many paragraphs it has (log notes).

function paragraphs(text) {
  return String(text || '').split(/\n{2,}|\n/).map(p => p.trim()).filter(Boolean)
}

const LONG = 420

export default function Expandable({ text, id, lang, lead = false, paraClass = 'notes-prose', wholeIfShort = false }) {
  const [open, setOpen] = useState(false)
  const parts = paragraphs(text)
  if (parts.length === 0) return null
  if (wholeIfShort && parts.join(' ').length <= LONG) {
    return <div id={id} lang={lang}>{parts.map((p, i) => <p key={i} className={paraClass}>{p}</p>)}</div>
  }
  const more = parts.length > 1 || parts[0].length > LONG
  // Only a long opening is cut short (and faded); a short one shows whole.
  const clipped = parts[0].length > LONG
  return (
    <div className={`writeup-text${clipped && !open ? ' is-faded' : ''}${lead ? ' writeup-text--lead' : ''}`}>
      <div id={id} lang={lang} className="writeup-body">
        {(open ? parts : parts.slice(0, 1)).map((p, i) => <p key={i} className={paraClass}>{p}</p>)}
      </div>
      {more && (
        <button type="button" className="k-more" aria-expanded={open} aria-controls={id} onClick={() => setOpen(o => !o)}>
          {open ? 'Show less' : 'Read more'}
          <span className={`k-more-chev${open ? ' is-open' : ''}`} aria-hidden="true"><Icon name="chevron" size={12} /></span>
        </button>
      )}
    </div>
  )
}
