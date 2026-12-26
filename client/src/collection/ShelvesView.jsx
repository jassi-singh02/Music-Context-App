import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import Cover from '../Cover'
import { LedgeRow, SpineRow } from './RecordShelf'
import { browseSearch, decadeOf, facetLabel, tagList } from './browse'
import { LEDGE_MAX, SPINES_MAX, TOP_SHELF_MAX, buildShelves, savedShelf, topStyles } from './shelves'
import TopShelfEditor from './TopShelfEditor'
import ManageShelves from './ManageShelves'
import Icon from '../icons'
import { SpotifyShelfChip } from './SpotifyShelf'
import { useSpotifyPlaylists, useSpotifyStatus } from '../spotify'

const BROWSE_COUNTRIES = 8
const BROWSE_STYLES = 10

// spotify: { sync, connected } when the shelf has a playlist (the chip).
function ShelfRow({ shelf, items, total, action, spotify }) {
  const headingId = `shelf-${shelf.id.replace(/[^a-z0-9]+/gi, '-')}`
  return (
    <section className={`shelf shelf--cabinet shelf--${shelf.style === 'spines' ? 'spines' : 'ledge'}`} aria-labelledby={headingId}>
      <div className="shelf-head">
        <div>
          <h3 className="shelf-title" id={headingId}>{shelf.title}</h3>
          <p className="shelf-subtitle">{shelf.subtitle}</p>
        </div>
        <div className="shelf-head-actions">
          {spotify && <SpotifyShelfChip shelfKey={shelf.id} title={shelf.title} sync={spotify.sync} connected={spotify.connected} />}
          {action}
          {total > 0 && (
            <Link className="k-chip" to={`/${browseSearch(shelf.browseQuery)}`} aria-label={`See all ${total} in ${shelf.title}`}>
              See all <b>{total.toLocaleString()}</b><Icon name="arrow" size={13} className="k-chip-arrow" />
            </Link>
          )}
        </div>
      </div>
      {shelf.style === 'spines'
        ? <SpineRow items={items.slice(0, SPINES_MAX)} label={shelf.title} />
        : <LedgeRow items={items.slice(0, LEDGE_MAX)} meta={shelf.meta} total={total}
            seeAll={`/${browseSearch(shelf.browseQuery)}`} />}
    </section>
  )
}

function TopShelf({ entry, albums, onChanged, spotify }) {
  const [editing, setEditing] = useState(false)
  if (editing) {
    return (
      <TopShelfEditor
        albums={albums}
        pinned={entry.items}
        onCancel={() => setEditing(false)}
        onSaved={() => { setEditing(false); onChanged() }}
      />
    )
  }
  if (entry.total === 0) {
    return (
      <section className="shelf shelf--empty" aria-labelledby="shelf-top">
        <h3 className="shelf-title" id="shelf-top">Top shelf</h3>
        <p className="shelf-subtitle">Up to {TOP_SHELF_MAX} favorites, in the order you choose. Nothing here until you pick them.</p>
        <button type="button" className="button" onClick={() => setEditing(true)}>Pick albums</button>
      </section>
    )
  }
  return (
    <ShelfRow
      {...entry}
      spotify={spotify}
      action={<button type="button" className="k-tool k-tool--sm" onClick={() => setEditing(true)}><Icon name="order" size={14} />Edit order</button>}
    />
  )
}

function BrowseBy({ albums }) {
  const groups = useMemo(() => {
    const decades = new Map()
    const countries = new Map()
    for (const a of albums) {
      const d = decadeOf(a.year)
      if (d) decades.set(d, (decades.get(d) || 0) + 1)
      if (a.country) countries.set(a.country, (countries.get(a.country) || 0) + 1)
    }
    return [
      { key: 'decade', label: 'Decade', items: [...decades.entries()].sort((a, b) => b[0].localeCompare(a[0])) },
      { key: 'country', label: 'Country', items: [...countries.entries()].sort((a, b) => b[1] - a[1]).slice(0, BROWSE_COUNTRIES) },
      { key: 'style', label: 'Style', items: topStyles(albums, BROWSE_STYLES) },
    ].filter(g => g.items.length)
  }, [albums])

  if (!groups.length) return null
  return (
    <section className="browse-by" aria-labelledby="browse-by-title">
      <h3 className="shelf-title" id="browse-by-title">Browse by</h3>
      {groups.map(g => (
        <div key={g.key} className="browse-by-group">
          <p className="eyebrow">{g.label}</p>
          <ul className="chips">
            {g.items.map(([value, count]) => (
              <li key={value}>
                <Link className="chip chip--link" to={`/${browseSearch({ [g.key]: [value] })}`}>
                  {facetLabel(g.key, value)} <span className="chip-count">{count}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}

function randomFrom(list, avoid) {
  if (!list.length) return null
  if (list.length === 1) return list[0]
  let pick
  do pick = list[Math.floor(Math.random() * list.length)]
  while (pick.id === avoid?.id)
  return pick
}

function PullOne({ albums, shelves }) {
  const [from, setFrom] = useState('')
  const pool = from ? shelves.find(s => s.shelf.id === from)?.items ?? albums : albums
  const [album, setAlbum] = useState(() => randomFrom(albums))

  function choose(id) {
    setFrom(id)
    const next = id ? shelves.find(s => s.shelf.id === id)?.items ?? albums : albums
    setAlbum(randomFrom(next))
  }

  return (
    <section className="pull-one" aria-labelledby="pull-one-title">
      <div className="pull-one-head">
        <h3 className="shelf-title" id="pull-one-title">Pull one off the shelf</h3>
        <label className="pull-one-from">
          <span>Only from</span>
          <select value={from} onChange={e => choose(e.target.value)}>
            <option value="">Whole collection</option>
            {shelves.filter(s => s.total > 0).map(s => (
              <option key={s.shelf.id} value={s.shelf.id}>{s.shelf.title}</option>
            ))}
          </select>
        </label>
      </div>
      {album && (
        <div className="pull-one-body" aria-live="polite">
          <Link to={`/album/${album.id}`} className="pull-one-cover"><Cover src={album.coverUrl} size="pull" /></Link>
          <div className="pull-one-info">
            <p className="pull-one-title"><Link to={`/album/${album.id}`}>{album.title}</Link></p>
            <p className="pull-one-artist">{album.artist}</p>
            <p className="album-tile-meta">
              {[album.year, album.styles[0] && facetLabel('style', album.styles[0]),
                album.plays ? `${album.plays.toLocaleString()} plays` : null].filter(Boolean).join(' · ')}
            </p>
            <button type="button" className="button" onClick={() => setAlbum(randomFrom(pool, album))} disabled={pool.length < 2}>
              Pull another
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

// savedShelves: your own shelves (R6e), shown right after Queue. An empty
// Top shelf (just the prompt to fill it) waits below the filled shelves.
function ShelvesView({ albums, scrobblesReady, savedShelves = [], onChanged }) {
  const tagNames = useMemo(() => new Map(tagList(albums)), [albums])
  const shelves = useMemo(
    () => buildShelves(albums, { scrobblesReady, saved: savedShelves.map(s => savedShelf(s, tagNames)) }),
    [albums, scrobblesReady, savedShelves, tagNames],
  )
  const spotifyStatus = useSpotifyStatus()
  const playlists = useSpotifyPlaylists(Boolean(spotifyStatus?.configured))
  const spotifyFor = shelf => {
    const sync = playlists?.get(shelf.id)?.sync
    return sync ? { sync, connected: Boolean(spotifyStatus?.connected) } : null
  }
  const [top, ...rest] = shelves
  const manage = (
    <ManageShelves shelves={savedShelves} tagNames={tagNames} onChanged={onChanged}
      spotify={spotifyStatus} playlists={playlists} />
  )
  return (
    <div className="shelves">
      {top.total > 0 && <TopShelf entry={top} albums={albums} onChanged={onChanged} spotify={spotifyFor(top.shelf)} />}
      {rest.map(entry => <ShelfRow key={entry.shelf.id} {...entry} spotify={spotifyFor(entry.shelf)} />)}
      {top.total === 0 && <TopShelf entry={top} albums={albums} onChanged={onChanged} />}
      <p className="shelf-note shelves-own">
        {savedShelves.length > 0 || spotifyStatus?.connected
          ? manage
          : 'Make your own shelf: pick filters in Browse all and press “Save as shelf”, or pin a tag.'}
      </p>
      {!scrobblesReady && (
        <p className="shelf-note">
          “Haven’t played in a while” and “Only heard part of” appear once your Last.fm history has finished syncing.
        </p>
      )}
      <BrowseBy albums={albums} />
      <PullOne albums={albums} shelves={shelves} />
    </div>
  )
}

export default ShelvesView
