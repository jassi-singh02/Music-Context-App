import { useEffect, useState } from 'react'
import { apiFetch } from './api'
import { formatTimestamp } from './shelf'

// The Context and Reviews tabs: what's been written about the album, from
// Wikipedia and MusicBrainz (stored) and Discogs (live). Context has the
// article, the people and the links; Reviews has the critics (Wikipedia's
// ratings box and reception section) and the Discogs community rating.
// Nothing here comes from Claude, apart from an old "Start with" pick,
// labelled as such. The album page requests the writeups when it opens and
// passes them in as `state`; Discogs loads when either tab is first shown
// (the server caches it, so switching tabs doesn't hit Discogs again).

const LANGUAGE_NAMES = new Intl.DisplayNames(['en'], { type: 'language' })

// "Japanese" for "ja"; the code itself if the browser doesn't know it.
function languageName(lang) {
  try {
    return LANGUAGE_NAMES.of(lang) || lang
  } catch {
    return lang
  }
}

const isForeign = lang => Boolean(lang) && lang !== 'en'

// The article through Google Translate, in a new tab (no key, nothing stored).
function translateUrl(url) {
  return `https://translate.google.com/translate?sl=auto&tl=en&u=${encodeURIComponent(url)}`
}

function paragraphs(text) {
  return String(text || '').split(/\n{2,}|\n/).map(p => p.trim()).filter(Boolean)
}

// First paragraph, with the rest behind "Read more".
function Expandable({ text, id, lang }) {
  const [open, setOpen] = useState(false)
  const parts = paragraphs(text)
  if (parts.length === 0) return null
  const shown = open ? parts : parts.slice(0, 1)
  return (
    <div className="writeup-text">
      <div id={id} lang={lang}>
        {shown.map((p, i) => <p key={i} className="notes-prose">{p}</p>)}
      </div>
      {parts.length > 1 && (
        <button type="button" className="link-button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(o => !o)}>
          {open ? 'Show less' : 'Read more'}
        </button>
      )}
    </div>
  )
}

function Attribution({ children }) {
  return <p className="writeup-source">{children}</p>
}

function WikipediaCredit({ url, lang }) {
  if (isForeign(lang)) {
    return (
      <Attribution>
        From the <a href={url} target="_blank" rel="noopener noreferrer">{languageName(lang)} Wikipedia</a>, CC BY-SA 4.0
      </Attribution>
    )
  }
  return (
    <Attribution>
      From <a href={url} target="_blank" rel="noopener noreferrer">Wikipedia</a>, CC BY-SA 4.0
    </Attribution>
  )
}

// No English article: the text is in its own language, with a way to read it in English.
function ForeignNote({ url, lang }) {
  if (!isForeign(lang)) return null
  return (
    <p className="writeup-foreign">
      No English article, so this is from the {languageName(lang)} Wikipedia.{' '}
      <a href={translateUrl(url)} target="_blank" rel="noopener noreferrer">Read in English (Google Translate) ↗</a>
    </p>
  )
}

function CriticScores({ ratings, url }) {
  return (
    <section className="writeup-block" aria-labelledby="critic-scores">
      <h3 className="timeline-group" id="critic-scores">Critic scores</h3>
      <table className="ratings-table">
        <tbody>
          {ratings.map(r => (
            <tr key={`${r.publication}|${r.score_text}`}>
              <th scope="row">
                {r.url
                  ? <a href={r.url} target="_blank" rel="noopener noreferrer">{r.publication}</a>
                  : r.publication}
              </th>
              <td>{r.score_text}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <WikipediaCredit url={url} />
    </section>
  )
}

function About({ person, label }) {
  if (!person?.summary) return null
  const id = `about-${person.role}`
  return (
    <section className="writeup-block" aria-labelledby={`${id}-heading`}>
      <h3 className="timeline-group" id={`${id}-heading`}>{label}: {person.name}</h3>
      {person.url && <ForeignNote url={person.url} lang={person.lang} />}
      <Expandable text={person.summary} id={`${id}-text`} lang={person.lang} />
      {person.url && <WikipediaCredit url={person.url} lang={person.lang} />}
    </section>
  )
}

function DiscogsCredit({ url }) {
  return (
    <Attribution>
      <a href={url} target="_blank" rel="noopener">Data provided by Discogs</a>
    </Attribution>
  )
}

// Styles and notes (Context tab). The rating is on the Reviews tab.
function DiscogsBlock({ discogs }) {
  const chips = discogs.styles.length ? discogs.styles : discogs.genres
  if (chips.length === 0 && !discogs.notes) return null
  return (
    <section className="writeup-block" aria-labelledby="discogs-heading">
      <h3 className="timeline-group" id="discogs-heading">Discogs</h3>
      {chips.length > 0 && (
        <ul className="chips" aria-label="Discogs styles">
          {chips.map(s => <li key={s} className="chip">{s}</li>)}
        </ul>
      )}
      {discogs.notes && <Expandable text={discogs.notes} id="discogs-notes" />}
      <DiscogsCredit url={discogs.url} />
    </section>
  )
}

function DiscogsRating({ discogs }) {
  const { average, count } = discogs.rating
  return (
    <section className="writeup-block" aria-labelledby="discogs-rating-heading">
      <h3 className="timeline-group" id="discogs-rating-heading">Discogs community</h3>
      <p className="writeup-rating">
        <span className="writeup-rating-value">{average.toFixed(2)}</span> / 5
        · {count.toLocaleString()} {count === 1 ? 'rating' : 'ratings'}
      </p>
      <DiscogsCredit url={discogs.url} />
    </section>
  )
}

// The live Discogs block, once the writeups say there is one.
function useDiscogs(albumId, state) {
  const [discogs, setDiscogs] = useState(null)
  const hasDiscogs = state.data?.hasDiscogs

  useEffect(() => {
    if (!hasDiscogs) return undefined
    let cancelled = false
    apiFetch(`/albums/${albumId}/discogs`)
      .then(data => { if (!cancelled) setDiscogs(data.discogs) })
      .catch(() => {}) // a source that fails just doesn't show
    return () => { cancelled = true }
  }, [albumId, hasDiscogs, state.data])

  return discogs
}

function WriteupsStatus({ state }) {
  if (state.status === 'loading') {
    return <p className="status" aria-live="polite">Gathering what’s been written about this album… (the first time can take half a minute)</p>
  }
  return <p className="status status--error" role="alert">{state.error}</p>
}

// Why the album has no article, from what each source answered.
function missingNote(w) {
  const { musicbrainz, wikipedia } = w.sources || {}
  if (musicbrainz === 'error') return 'MusicBrainz didn’t answer. It’ll try again next time you open this album.'
  if (musicbrainz === 'none' || musicbrainz === null) {
    return `Couldn’t match this album on MusicBrainz, so there’s no Wikipedia or Discogs entry to pull from.${w.verified ? '' : ' Pick the right album on the Album tab to try again.'}`
  }
  if (wikipedia === 'error') return 'Wikipedia didn’t answer. It’ll try again next time you open this album.'
  return 'MusicBrainz has this album, but no Wikipedia article (in any language) is linked to it.'
}

function WriteupsPanel({ album, state }) {
  const discogs = useDiscogs(album.id, state)
  if (state.status !== 'done') return <WriteupsStatus state={state} />

  const w = state.data
  const wiki = w.wikipedia
  const hasArticle = Boolean(wiki && (wiki.summary || wiki.reception))
  // Classical: composer and performer, each labelled. Otherwise the artist's
  // summary stands in only when the album itself has no summary.
  const people = w.isClassical
    ? [[w.artist, 'About the composer'], [w.performer, 'About the performer']]
    : wiki?.summary ? [] : [[w.artist, 'About the artist']]
  const shownPeople = people.filter(([p]) => p?.summary)

  return (
    <div className="writeups">
      {!hasArticle && <p className="writeup-note">{missingNote(w)}</p>}

      {(w.scene || w.startWith) && (
        <dl className="context-facts">
          {w.scene && <div><dt>Scene</dt><dd>{w.scene}</dd></div>}
          {w.startWith && (
            <div>
              <dt>Start with</dt>
              <dd>{w.startWith} <span className="writeup-aside">· Claude’s pick (earlier)</span></dd>
            </div>
          )}
        </dl>
      )}

      {wiki?.summary && (
        <section className="writeup-block" aria-labelledby="wiki-heading">
          <h3 className="timeline-group" id="wiki-heading">
            {isForeign(wiki.lang) ? `From the ${languageName(wiki.lang)} Wikipedia` : 'From Wikipedia'}
          </h3>
          <ForeignNote url={wiki.url} lang={wiki.lang} />
          <Expandable text={wiki.summary} id="wiki-summary" lang={wiki.lang} />
          <WikipediaCredit url={wiki.url} lang={wiki.lang} />
        </section>
      )}

      {shownPeople.map(([person, label]) => <About key={label} person={person} label={label} />)}

      {discogs && <DiscogsBlock discogs={discogs} />}

      <section className="writeup-block" aria-labelledby="links-heading">
        <h3 className="timeline-group" id="links-heading">Elsewhere</h3>
        <ul className="writeup-links">
          {w.links.map(l => (
            <li key={l.label}>
              <a href={l.url} target="_blank" rel="noopener noreferrer">
                {l.label}{isForeign(l.lang) ? ` (${languageName(l.lang)})` : ''} ↗
              </a>
            </li>
          ))}
        </ul>
      </section>

      {w.fetchedAt && <p className="context-meta">Gathered {formatTimestamp(w.fetchedAt)}</p>}
    </div>
  )
}

// Where to read more reviews, from the links the writeups already carry.
const REVIEW_SITES = new Set(['AllMusic', 'Rate Your Music', 'Discogs'])

// The Reviews tab: what critics and listeners made of the album.
export function ReviewsPanel({ album, state }) {
  const discogs = useDiscogs(album.id, state)
  if (state.status !== 'done') return <WriteupsStatus state={state} />

  const w = state.data
  const wiki = w.wikipedia
  const reviewLinks = w.links.filter(l => REVIEW_SITES.has(l.label))
  const hasReviews = w.ratings.length > 0 || Boolean(wiki?.reception) || Boolean(discogs?.rating)
  const hasArticle = Boolean(wiki && (wiki.summary || wiki.reception))

  return (
    <div className="writeups">
      {!hasReviews && (
        <p className="writeup-note">
          {hasArticle
            ? 'The Wikipedia article has no critic scores or reception section.'
            : missingNote(w)}
        </p>
      )}

      {w.ratings.length > 0 && <CriticScores ratings={w.ratings} url={wiki.url} />}

      {wiki?.reception && (
        <section className="writeup-block" aria-labelledby="reception-heading">
          <h3 className="timeline-group" id="reception-heading">{wiki.receptionHeading || 'Critical reception'}</h3>
          <ForeignNote url={wiki.url} lang={wiki.lang} />
          <Expandable text={wiki.reception} id="wiki-reception" lang={wiki.lang} />
          <WikipediaCredit url={wiki.url} lang={wiki.lang} />
        </section>
      )}

      {discogs?.rating && <DiscogsRating discogs={discogs} />}

      {reviewLinks.length > 0 && (
        <section className="writeup-block" aria-labelledby="more-reviews-heading">
          <h3 className="timeline-group" id="more-reviews-heading">More reviews</h3>
          <ul className="writeup-links">
            {reviewLinks.map(l => (
              <li key={l.label}>
                <a href={l.url} target="_blank" rel="noopener noreferrer">{l.label} ↗</a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

export default WriteupsPanel
