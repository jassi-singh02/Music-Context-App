import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import Cover from '../Cover'
import Icon from '../icons'
import { UndoToast } from '../RecCard'
import { AREAS, areaBox, areaOf, placeCovers } from '../../../shared/mood-map.mjs'
import { CLEAR_ALL, NO_FILTERS, applyFacets, browseSearch, describeFilters, facetLabel, filtersKey, inOrder, orderOf, sortAlbums } from './browse'
import { useFilters, useIsPhone, useShelfToast } from './hooks'
import { AlbumRow } from './cards'
import ActiveChips from './ActiveChips'
import FilterSheet from './FilterSheet'
import ListHeader from './ListHeader'
import ShelfBar from './ShelfBar'

const MIN_HEIGHT = 560
const MAX_HEIGHT = 820
const COVER_MAX = 44
const COVER_MAX_ZOOMED = 88
const NAME_ROOM = 130 // px a cover's name needs beside it before it flips
const PHONE_COVERS = 3 // per area

const albumsText = n => `${n.toLocaleString()} ${n === 1 ? 'album' : 'albums'}`
const areaName = area => `${facetLabel('energy', area.energy)} · ${facetLabel('feel', area.feel)}`

// An element's width, kept up to date. Measured before the first paint, so
// the map never shows empty first.
function useWidth() {
  const ref = useRef(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    setWidth(Math.floor(ref.current.getBoundingClientRect().width))
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)))
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return [ref, width]
}

// The map: nine areas you can pick, with every scored cover on top. With one
// area picked it fills the map. The covers are for the mouse; by keyboard or
// screen reader you pick an area and get its albums as a list.
function MapCanvas({ albums, counts, zoom, isLit, onPick, onClear }) {
  const [ref, width] = useWidth()
  const height = Math.round(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, width * 0.6)))
  const { size, places } = useMemo(
    () => (width ? placeCovers(albums, { width, height, zoom, maxSize: zoom ? COVER_MAX_ZOOMED : COVER_MAX }) : { size: 0, places: [] }),
    [albums, width, height, zoom],
  )
  return (
    <div className="mood-frame" onKeyDown={e => { if (e.key === 'Escape' && zoom) onClear() }}>
      <p className="mood-axis mood-axis--up" aria-hidden="true"><span>Calmer</span><span>Louder</span></p>
      <div className="mood-map" ref={ref} style={{ height }}>
        {width > 0 && AREAS.map(area => {
          const box = areaBox(area, { width, height, zoom })
          return box && (
            <button key={area.key} type="button" className={`mood-area${isLit(area) ? '' : ' is-dim'}`} style={box}
              aria-pressed={zoom === area.key} disabled={counts[area.key] === 0} onClick={() => onPick(area)}
              title={zoom ? 'Back to the whole map' : `See the ${areaName(area)} albums`}>
              <span className="mood-area-name">
                {areaName(area)} <span className="mood-area-count">{counts[area.key]}<span className="visually-hidden"> albums</span></span>
              </span>
            </button>
          )
        })}
        <div aria-hidden="true">
          {places.map(({ album, area, x, y }) => (
            <Link key={album.id} to={`/album/${album.id}`} tabIndex={-1}
              className={`mood-cover${isLit(AREAS.find(a => a.key === area)) ? '' : ' is-dim'}${x < NAME_ROOM ? ' is-left' : x > width - NAME_ROOM ? ' is-right' : ''}${y > height - 90 ? ' is-low' : ''}`}
              style={{ width: size, height: size, transform: `translate(${x - size / 2}px, ${y - size / 2}px)` }}>
              <Cover src={album.coverUrl} size="mini" />
              {zoom && !album.coverUrl && <span className="mood-cover-title">{album.title}</span>}
              <span className="mood-cover-name"><b>{album.title}</b>{album.artist}</span>
            </Link>
          ))}
        </div>
      </div>
      <p className="mood-axis" aria-hidden="true"><span>Darker</span><span>Brighter</span></p>
    </div>
  )
}

// The phone's map: the same nine areas as a grid of buttons, each with its
// count and its most played covers.
function MapGrid({ albums, counts, isPicked, onPick }) {
  const top = useMemo(() => {
    const byArea = Object.fromEntries(AREAS.map(a => [a.key, []]))
    for (const album of sortAlbums(albums, 'plays')) if (byArea[areaOf(album)].length < PHONE_COVERS) byArea[areaOf(album)].push(album)
    return byArea
  }, [albums])
  return (
    <div className="mood-grid">
      {AREAS.map(area => (
        <button key={area.key} type="button" className={`mood-cell${isPicked(area) ? ' is-on' : ''}`} aria-pressed={isPicked(area)}
          disabled={counts[area.key] === 0} onClick={() => onPick(area)}>
          <span className="mood-cell-name">{areaName(area)}</span>
          <span className="mood-cell-count">{albumsText(counts[area.key])}</span>
          <span className="mood-cell-covers">{top[area.key].map(a => <Cover key={a.id} src={a.coverUrl} size="mini" />)}</span>
        </button>
      ))}
    </div>
  )
}

// The mood map (slice M3): the Collection laid out by how it feels, up for
// louder and right for brighter. Picking an area sets the Energy and Feel
// filters, so it opens in Browse all and saves as a shelf like any others.
// The other filters and the search box narrow what's on the map.
function MoodMap({ albums, savedShelves = [], state, update, onReload }) {
  const phone = useIsPhone()
  const { toast, undoSave, shelfSaved } = useShelfToast({ state, update, onReload })
  const { base, shelf, tagNames, counts: facetTotals, allCounts, toggle, rail } = useFilters({ albums, state, update, onReload })

  const energy = state.energy.filter(word => word !== 'unscored')
  const { feel } = state
  const picked = energy.length > 0 || feel.length > 0
  const isLit = area => (!energy.length || energy.includes(area.energy)) && (!feel.length || feel.includes(area.feel))
  const zoom = energy.length === 1 && feel.length === 1 ? `${energy[0]}-${feel[0]}` : null

  const all = useMemo(() => applyFacets(base, { ...state, energy: [], feel: [] }), [base, state])
  const scored = useMemo(() => all.filter(a => a.mood), [all])
  const counts = useMemo(() => {
    const out = Object.fromEntries(AREAS.map(a => [a.key, 0]))
    for (const album of scored) out[areaOf(album)] += 1
    return out
  }, [scored])
  const order = orderOf(state, shelf)
  const inside = picked ? inOrder(applyFacets(scored, { ...NO_FILTERS, energy, feel }), order, state, shelf) : []
  const missing = all.length - scored.length

  // A saved shelf you came from is left alone: picking an area isn't editing it.
  const clear = () => update({ energy: [], feel: [], saved: null })
  const pick = area => (zoom === area.key ? clear() : update({ energy: [area.energy], feel: [area.feel], saved: null }))

  if (!albums.some(a => a.mood)) {
    return (
      <p className="status shelf-empty">
        No mood scores yet. They’re looked up in the background, starting about five minutes after the app does. Albums need an exact Spotify match.
      </p>
    )
  }
  return (
    <div className={`mood-page${phone ? '' : ' mood-page--wide'}`}>
      <div className="browse-toolbar">
        <FilterSheet {...rail} resultCount={picked ? inside.length : scored.length} onClearAll={() => update(CLEAR_ALL)} />
        <ActiveChips state={state} shelf={shelf} update={update} tagNames={tagNames} />
      </div>

      {scored.length === 0
        ? <p className="status shelf-empty">No albums with a mood score match. Try fewer filters or another spelling.</p>
        : phone
          ? <MapGrid albums={scored} counts={counts} isPicked={area => picked && isLit(area)} onPick={pick} />
          : <MapCanvas albums={scored} counts={counts} zoom={counts[zoom] ? zoom : null} isLit={isLit} onPick={pick} onClear={clear} />}

      {picked && inside.length > 0 && (
        <section className="mood-list" aria-labelledby="mood-list-title">
          <div className="mood-list-head">
            <h3 className="shelf-title" id="mood-list-title">
              {describeFilters({ energy, feel }, tagNames)} <span className="shelf-count">· {albumsText(inside.length)}</span>
            </h3>
            <button type="button" className="k-tool k-tool--sm" onClick={clear}><Icon name="back" size={13} />Whole map</button>
            <Link className="k-chip" to={`/${browseSearch(state)}`}>Open in Browse all<Icon name="arrow" size={13} className="k-chip-arrow" /></Link>
          </div>
          <ShelfBar key={filtersKey(state)} state={state} savedShelves={savedShelves} tagNames={tagNames} update={update} onReload={onReload}
            onSaved={shelfSaved} />
          <div className={phone ? undefined : 'browse-results--table'}>
            {!phone && (
              <ListHeader order={order} onSort={sort => update({ sort, sortChosen: true })} all={allCounts} counts={facetTotals} state={state}
                onToggle={toggle} onClear={key => update({ [key]: [] })} />
            )}
            <ul className="album-lines">{inside.map(a => <AlbumRow key={a.id} album={a} styles={state.style} />)}</ul>
          </div>
        </section>
      )}
      {!picked && scored.length > 0 && <p className="mood-hint">Pick an area to list its albums or save it as a shelf.</p>}
      {missing > 0 && (
        <p className="mood-hint">
          <Link to={`/${browseSearch({ ...state, energy: ['unscored'], feel: [], saved: null })}`}>{albumsText(missing)}</Link>
          {' '}{missing === 1 ? 'has' : 'have'} no mood score, so {missing === 1 ? 'it isn’t' : 'they aren’t'} on the map.
        </p>
      )}
      <UndoToast toast={toast} onUndo={undoSave} />
    </div>
  )
}

export default MoodMap
