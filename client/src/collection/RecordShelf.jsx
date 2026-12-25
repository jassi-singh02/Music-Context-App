import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import Cover from '../Cover'
import { defaultMeta } from './browse'
import { StatusPill } from '../badges'

// Record shelves (design pass, Dec 2026). Two ways to draw a shelf:
// LedgeRow stands covers face-out on a ledge; hovering one slides its record
// up out of the sleeve. SpineRow files albums spine-out (a slice of the real
// cover, title up the spine); hover or focus pulls one out face-first.
// On touch screens there's no hover: the ledge swipes and the cover at its
// left edge slides out; the first tap on a spine pulls it out, the second
// opens the album.

const canHover = () => typeof window !== 'undefined' && window.matchMedia('(hover: hover)').matches
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
const PULL_MS = 320 // the spine's pull-out transition (index.css .spine)
const LEDGE_SLOTS = 8 // a ledge has room for 8; empty room stays as bare shelf
// A long title or artist gets a thicker spine with room for two lines.
const THICK_CHARS = 24
const isThick = album => album.title.length > THICK_CHARS || album.artist.length > THICK_CHARS

// Scroll position of a sideways row: can it go left / right?
function useEdges(ref) {
  const [edges, setEdges] = useState({ left: false, right: false })
  const update = useCallback(() => {
    const el = ref.current
    if (!el) return
    // Only a row that scrolls (the plank may overhang one that doesn't).
    if (getComputedStyle(el).overflowX === 'visible') {
      setEdges(e => (e.left || e.right ? { left: false, right: false } : e))
      return
    }
    const left = el.scrollLeft > 4
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4
    setEdges(e => (e.left === left && e.right === right ? e : { left, right }))
  }, [ref])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    el.addEventListener('scroll', update, { passive: true })
    return () => { observer.disconnect(); el.removeEventListener('scroll', update) }
  }, [ref, update])
  return [edges, update]
}

export function LedgeRow({ items, meta = defaultMeta, seeAll, total }) {
  const row = useRef(null)
  const [edges] = useEdges(row)
  const [front, setFront] = useState(0)
  const scrollable = edges.left || edges.right
  // The Queue shelf: every cover would say Queued.
  const allQueued = items.length > 0 && items.every(a => a.queuedAt)

  useEffect(() => {
    const el = row.current
    if (!el) return
    let timer
    const pick = () => {
      const start = el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).paddingLeft)
      let best = 0
      let distance = Infinity
      ;[...el.querySelectorAll('.ledge-item')].forEach((item, i) => {
        const d = Math.abs(item.getBoundingClientRect().left - start)
        if (d < distance) { distance = d; best = i }
      })
      setFront(best)
    }
    const onScroll = () => { clearTimeout(timer); timer = setTimeout(pick, 60) }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => { clearTimeout(timer); el.removeEventListener('scroll', onScroll) }
  }, [])

  return (
    <div className={`ledge-shelf${scrollable ? ' is-scrollable' : ''}`}>
      <ul className="ledge-row" ref={row}>
        {items.map((album, i) => {
          const line = meta(album)
          return (
            <li key={album.id} className={`ledge-item${i === front ? ' is-front' : ''}`}>
              <Link to={`/album/${album.id}`} className="ledge-link">
                <span className="ledge-sleeve">
                  <span className="ledge-disc" aria-hidden="true" />
                  <span className="ledge-cover">
                    <Cover src={album.coverUrl} size="ledge" />
                    {!allQueued && album.queuedAt && <StatusPill status="queued" small onCover />}
                  </span>
                </span>
                <span className="album-tile-title">{album.title}</span>
                <span className="album-tile-artist">{album.artist}</span>
                {line && <span className="album-tile-meta">{line}</span>}
              </Link>
            </li>
          )
        })}
        {seeAll && total > items.length && (
          <li className="ledge-item ledge-more">
            <Link to={seeAll} className="ledge-link">
              <span className="ledge-sleeve"><span className="ledge-more-box">See all<span aria-hidden="true"> →</span></span></span>
            </Link>
          </li>
        )}
        {Array.from({ length: Math.max(0, LEDGE_SLOTS - items.length) }, (_, i) => (
          <li key={`gap-${i}`} className="ledge-item ledge-gap" aria-hidden="true"><span className="ledge-sleeve" /></li>
        ))}
      </ul>
      {scrollable && (
        <div className="ledge-dots" aria-hidden="true">
          {items.map((album, i) => <i key={album.id} className={i === front ? 'is-on' : undefined} />)}
        </div>
      )}
    </div>
  )
}

export function SpineRow({ items, label }) {
  const row = useRef(null)
  const [edges, updateEdges] = useEdges(row)
  const [out, setOut] = useState(null)
  const [picked, setPicked] = useState(null)

  function centre(el) {
    const go = () => {
      row.current?.scrollTo({ left: el.offsetLeft + el.offsetWidth / 2 - row.current.clientWidth / 2, behavior: reducedMotion() ? 'auto' : 'smooth' })
      setTimeout(updateEdges, 400)
    }
    if (reducedMotion()) go()
    else setTimeout(go, PULL_MS)
  }

  function onClick(e, album) {
    if (canHover() || out === album.id) return
    // Touch: the first tap pulls the album out, the second opens it.
    e.preventDefault()
    setOut(album.id)
    setPicked(album)
    centre(e.currentTarget)
  }

  const page = dir => row.current?.scrollBy({ left: dir * row.current.clientWidth * 0.7, behavior: reducedMotion() ? 'auto' : 'smooth' })

  return (
    <div className={`spine-shelf${edges.left ? ' more-left' : ''}${edges.right ? ' more-right' : ''}`}>
      <div className="spine-frame">
        <button type="button" className="spine-nav spine-nav--left" onClick={() => page(-1)} tabIndex={-1}
          aria-label={`Scroll ${label} left`} hidden={!edges.left}>‹</button>
        <ul className="spine-row" ref={row}>
          {items.map(album => (
            <li key={album.id} className={`spine${isThick(album) ? ' spine--thick' : ''}${out === album.id ? ' is-out' : ''}`}>
              <Link to={`/album/${album.id}`} className="spine-link" onClick={e => onClick(e, album)}
                aria-label={`${album.title} by ${album.artist}`} title={`${album.title} · ${album.artist}`}>
                <Cover src={album.coverUrl} size="spine" />
                <span className="spine-text" aria-hidden="true">
                  <span className="spine-title">{album.title}</span>
                  <span className="spine-artist">{album.artist}</span>
                </span>
              </Link>
            </li>
          ))}
          <li className="spine-bookend" aria-hidden="true" />
        </ul>
        <button type="button" className="spine-nav spine-nav--right" onClick={() => page(1)} tabIndex={-1}
          aria-label={`Scroll ${label} right`} hidden={!edges.right}>›</button>
      </div>
      <div className="shelf-plank" aria-hidden="true" />
      {!canHover() && (
        <p className="spine-pick" aria-live="polite">
          {picked
            ? <><Link to={`/album/${picked.id}`}>{picked.title}</Link> · {picked.artist} <span className="spine-hint">— tap again to open</span></>
            : <span className="spine-hint">Tap a spine to pull it out</span>}
        </p>
      )}
    </div>
  )
}
