import { Link } from 'react-router'
import Cover from '../Cover'
import { countryName } from '../shelf'
import { defaultMeta, facetLabel, listenedText } from './browse'
import { StatusPill, TagTicket } from '../badges'
import { SpotifyLink } from '../icons'

// Tags after a list row's title; the rest fold into "+N".
const MAX_ROW_TAGS = 3

// showQueued: false when every album in the list is queued (the pill would say nothing).
export function AlbumCard({ album, meta = defaultMeta, id, showQueued = true }) {
  const line = meta(album)
  return (
    <li className="album-tile" id={id}>
      <Link to={`/album/${album.id}`} className="album-tile-link">
        <span className="album-tile-cover">
          <Cover src={album.coverUrl} size="tile" />
          {showQueued && album.queuedAt && <StatusPill status="queued" small onCover />}
        </span>
        <span className="album-tile-title">{album.title}</span>
        <span className="album-tile-artist">{album.artist}</span>
        {line && <span className="album-tile-meta">{line}</span>}
      </Link>
    </li>
  )
}

// List row: small cover, title / artist, then a cell per column of the
// list's headers (ListHeader.jsx). styles: the styles being filtered on, so a
// list of ambient albums says Ambient, not each album's main style.
export function AlbumRow({ album, id, showQueued = true, styles = [] }) {
  const style = album.styles.find(s => styles.includes(s)) ?? album.styles[0]
  return (
    <li className="album-line" id={id}>
      <Link to={`/album/${album.id}`} className="album-line-link">
        <Cover src={album.coverUrl} size="mini" />
        <span className="album-line-main">
          <span className="album-line-title">
            <span className="album-line-title-text">{album.title}</span>
            {showQueued && album.queuedAt && <StatusPill status="queued" small />}
            {album.tags.slice(0, MAX_ROW_TAGS).map(t => <TagTicket key={t.id} name={t.name} small />)}
            {album.tags.length > MAX_ROW_TAGS && (
              <TagTicket small name={`+${album.tags.length - MAX_ROW_TAGS}`}
                title={album.tags.slice(MAX_ROW_TAGS).map(t => t.name).join(', ')} />
            )}
          </span>
          <span className="album-line-artist">{album.artist}</span>
        </span>
        <span className="album-line-cell album-line-style">{style ? facetLabel('style', style) : '—'}</span>
        <span className="album-line-cell album-line-year">{album.year ?? '—'}</span>
        <span className="album-line-cell album-line-label">{album.label ?? '—'}</span>
        <span className="album-line-cell album-line-country">{countryName(album.country) ?? '—'}</span>
        <span className="album-line-cell album-line-listened">{listenedText(album) ?? '—'}</span>
        <span className="album-line-cell album-line-plays">
          {album.plays ? <>{album.plays.toLocaleString()}<span className="visually-hidden"> {album.plays === 1 ? 'play' : 'plays'}</span></> : '—'}
        </span>
      </Link>
      <SpotifyLink url={album.spotifyUrl} label={`${album.title} by ${album.artist}`} className="album-line-spotify" />
    </li>
  )
}
