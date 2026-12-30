import { useState } from 'react'
import Icon from './icons'
import Expandable from './Expandable'
import { formatTimestamp } from './shelf'
import { aggregateScores } from './album/facts'

// The Context and Critics tabs: what's been written about the album, from
// Wikipedia and MusicBrainz (stored) and Discogs (live). Context has the
// article, the people and the links; Critics has the critics (Wikipedia's
// ratings box and reception section) and the Discogs community rating.
// Nothing here comes from Claude. The album page requests the writeups when
// it opens and passes them in as `state`, and Discogs (live) as `discogs`.
// One home per fact: scene, styles and "Start with" live elsewhere on the
// page (header, liner notes, tracklist), and AllMusic only under Critics.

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

// Site buttons: a black mark, the name, and an arrow; marks are shared
// with the liner notes so the sites read the same across the page.
const SITE_MARKS = { Wikipedia: 'W', Discogs: 'D', 'Rate Your Music': 'RYM', 'Last.fm': 'fm', AllMusic: 'AM' }

function SiteLinks({ links, label }) {
  return (
    <ul className="site-links" aria-label={label}>
      {links.map(l => (
        <li key={l.label}>
          <a className="k-site" href={l.url} target="_blank" rel="noopener noreferrer">
            <span className="k-site-mark" aria-hidden="true">{SITE_MARKS[l.label] || l.label.slice(0, 2)}</span>
            <span className="k-site-name">{l.label}{isForeign(l.lang) ? ` (${languageName(l.lang)})` : ''}</span>
            <span className="k-site-go" aria-hidden="true"><Icon name="external" size={12} /></span>
            <span className="visually-hidden"> (opens in a new tab)</span>
          </a>
        </li>
      ))}
    </ul>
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

// "93/100" → ['93', '/100']; "B" → ['B', ''].
function splitScore(text) {
  const m = String(text || '').match(/^\s*([\d.]+)\s*(\/\s*[\d.]+)\s*$/)
  return m ? [m[1], m[2].replace(/\s+/g, '')] : [String(text || ''), '']
}

const SHOWN_SCORES = 6

// The critics as tiles: an aggregator (Metacritic) big and dark, the Discogs
// community beside it, then each publication; the rest behind "Show all".
function CriticScores({ ratings, url, discogs }) {
  const [all, setAll] = useState(false)
  const lead = aggregateScores(ratings)[0] || null
  const rest = ratings.filter(r => r !== lead)
  const shown = all ? rest : rest.slice(0, SHOWN_SCORES)
  const Tile = ({ r }) => {
    const [value, outOf] = splitScore(r.score_text)
    const name = r.url ? <a href={r.url} target="_blank" rel="noopener noreferrer">{r.publication}</a> : r.publication
    return <li className="score"><span className="score-v">{value}{outOf && <small>{outOf}</small>}</span><span className="score-p">{name}</span></li>
  }
  return (
    <section className="writeup-block" aria-labelledby="critic-scores">
      <h3 className="sub-title" id="critic-scores">Critic scores</h3>
      <ul className="scores">
        {lead && (() => {
          const [value, outOf] = splitScore(lead.score_text)
          return (
            <li className="score score--lead">
              <span className="score-v">{value}</span>
              <span className="score-p">{lead.publication}{outOf && ` · ${outOf}`}<span className="score-note">The critics’ consensus</span></span>
            </li>
          )
        })()}
        {discogs?.rating && (
          <li className="score">
            <span className="score-v">{discogs.rating.average.toFixed(2)}<small>/5</small></span>
            <span className="score-p"><a href={discogs.url} target="_blank" rel="noopener">Discogs</a> · {discogs.rating.count.toLocaleString()} ratings</span>
          </li>
        )}
        {shown.map(r => <Tile key={`${r.publication}|${r.score_text}`} r={r} />)}
      </ul>
      {rest.length > SHOWN_SCORES && (
        <button type="button" className="k-more" aria-expanded={all} onClick={() => setAll(a => !a)}>
          {all ? 'Show fewer' : `Show all ${rest.length} scores`}
          <span className={`k-more-chev${all ? ' is-open' : ''}`} aria-hidden="true"><Icon name="chevron" size={12} /></span>
        </button>
      )}
      {url && ratings.length > 0 && <WikipediaCredit url={url} />}
    </section>
  )
}

const ROLE_NOTE = { member: 'member', alias: 'also as', group: 'band' }

// Your plays under each name the artist records as (members, bands, other
// names, from MusicBrainz), when there's more than the one name.
function Circle({ circle, id }) {
  if (!circle || circle.length < 2) return null
  const max = circle[0].plays
  return (
    <div className="circle">
      <h4 className="circle-title" id={`${id}-circle`}>Your plays under their names</h4>
      <ol className="circle-rows" aria-labelledby={`${id}-circle`}>
        {circle.map(c => (
          <li key={c.name} className={c.role === 'self' ? 'is-self' : undefined}>
            <span className="circle-name" title={c.name}>
              {c.name}
              {c.role === 'self' ? <small>this album</small> : ROLE_NOTE[c.role] && <small>{ROLE_NOTE[c.role]}</small>}
            </span>
            <span className="circle-bar" aria-hidden="true"><i style={{ width: `${Math.max(3, (c.plays / max) * 100)}%` }} /></span>
            <span className="circle-n">{c.plays.toLocaleString()}</span>
          </li>
        ))}
      </ol>
      <Attribution>Names from MusicBrainz, plays from your Last.fm</Attribution>
    </div>
  )
}

function About({ person, label, circle }) {
  const hasCircle = circle?.length > 1
  if (!person?.summary && !hasCircle) return null
  const id = `about-${person.role}`
  return (
    <section className="ctx-card" aria-labelledby={`${id}-heading`}>
      <span className="ctx-card-label">{label}</span>
      <h3 className="ctx-card-title" id={`${id}-heading`}>{person.name}</h3>
      {person.summary && person.url && <ForeignNote url={person.url} lang={person.lang} />}
      {person.summary && <Expandable text={person.summary} id={`${id}-text`} lang={person.lang} />}
      {person.summary && person.url && <WikipediaCredit url={person.url} lang={person.lang} />}
      <Circle circle={circle} id={id} />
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

// The release notes, as a card (Context tab). Styles are in the liner
// notes; the community rating is on the Critics tab.
function DiscogsNotes({ discogs }) {
  if (!discogs.notes) return null
  return (
    <section className="ctx-card" aria-labelledby="discogs-heading">
      <span className="ctx-card-label">From the release notes · Discogs</span>
      <h3 className="ctx-card-title" id="discogs-heading">On the sleeve</h3>
      <Expandable text={discogs.notes} id="discogs-notes" />
      <DiscogsCredit url={discogs.url} />
    </section>
  )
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
  if (musicbrainz === 'error') return 'MusicBrainz didn’t answer (it’s often overloaded). The app is trying again in the background, so check back in a few minutes.'
  if (musicbrainz === 'none' || musicbrainz === null) {
    return `Couldn’t match this album on MusicBrainz, so there’s no Wikipedia or Discogs entry to pull from.${w.verified ? '' : ' Pick the right album on the Album tab to try again.'}`
  }
  if (wikipedia === 'error') return 'Wikipedia didn’t answer. The app is trying again in the background, so check back in a few minutes.'
  return 'MusicBrainz has this album, but no Wikipedia article (in any language) is linked to it.'
}

function WriteupsPanel({ state, discogs }) {
  if (state.status !== 'done') return <WriteupsStatus state={state} />

  const w = state.data
  const wiki = w.wikipedia
  const hasArticle = Boolean(wiki && (wiki.summary || wiki.reception))
  // Classical: composer and performer, each labelled. Otherwise the artist's
  // summary, as a card beside the story.
  const people = w.isClassical
    ? [[w.artist, 'About the composer'], [w.performer, 'About the performer']]
    : [[w.artist, 'About the artist']]
  const shownPeople = people.filter(([p]) => p?.summary || (p === w.artist && w.circle?.length > 1))
  // AllMusic lives under Critics.
  const links = w.links.filter(l => l.label !== 'AllMusic')

  return (
    <div className="writeups">
      {!hasArticle && <p className="writeup-note">{missingNote(w)}</p>}

      {wiki?.summary && (
        <section className="writeup-block" aria-labelledby="wiki-heading">
          <div className="sub-head">
            <h3 className="sub-title" id="wiki-heading">The album</h3>
            <span className="sub-meta">{isForeign(wiki.lang) ? `${languageName(wiki.lang)} Wikipedia` : 'Wikipedia'}</span>
          </div>
          <ForeignNote url={wiki.url} lang={wiki.lang} />
          <Expandable text={wiki.summary} id="wiki-summary" lang={wiki.lang} lead />
          <WikipediaCredit url={wiki.url} lang={wiki.lang} />
        </section>
      )}

      {(shownPeople.length > 0 || discogs?.notes) && (
        <div className="ctx-grid">
          {shownPeople.map(([person, label]) => (
            <About key={label} person={person} label={label} circle={person === w.artist ? w.circle : null} />
          ))}
          {discogs && <DiscogsNotes discogs={discogs} />}
        </div>
      )}

      <section className="writeup-block" aria-labelledby="links-heading">
        <h3 className="sub-title" id="links-heading">Elsewhere</h3>
        <SiteLinks links={links} label="This album elsewhere" />
      </section>

      {w.fetchedAt && <p className="context-meta">Gathered {formatTimestamp(w.fetchedAt)}</p>}
    </div>
  )
}

// Where to read more reviews, from the links the writeups already carry.
const REVIEW_SITES = new Set(['AllMusic', 'Rate Your Music'])

// The Critics tab: what critics and listeners made of the album. Your own
// rating isn't here: it's the first stat card.
export function ReviewsPanel({ state, discogs }) {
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

      {(w.ratings.length > 0 || discogs?.rating) && <CriticScores ratings={w.ratings} url={wiki?.url} discogs={discogs} />}

      {wiki?.reception && (
        <section className="writeup-block" aria-labelledby="reception-heading">
          <div className="sub-head">
            <h3 className="sub-title" id="reception-heading">{wiki.receptionHeading || 'Critical reception'}</h3>
            <span className="sub-meta">Wikipedia</span>
          </div>
          <ForeignNote url={wiki.url} lang={wiki.lang} />
          <div className="pullq"><Expandable text={wiki.reception} id="wiki-reception" lang={wiki.lang} /></div>
          <WikipediaCredit url={wiki.url} lang={wiki.lang} />
        </section>
      )}

      {reviewLinks.length > 0 && (
        <section className="writeup-block" aria-labelledby="more-reviews-heading">
          <h3 className="sub-title" id="more-reviews-heading">More reviews</h3>
          <SiteLinks links={reviewLinks} label="More reviews" />
        </section>
      )}
    </div>
  )
}

export default WriteupsPanel
