import { Link } from 'react-router'
import Cover from '../Cover'
import TagIcon from '../TagIcon'
import { countryName } from '../shelf'
import { defaultMeta, facetLabel } from './browse'

// Tags after a list row's title; the rest fold into "+N".
const MAX_ROW_TAGS = 3

const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`

export function AlbumCard({ album, meta = defaultMeta, id }) {
  const line = meta(album)
  return (
    <li className="album-tile" id={id}>
      <Link to={`/album/${album.id}`} className="album-tile-link">
        <span className="album-tile-cover">
          <Cover src={album.coverUrl} size="tile" />
          {album.queuedAt && <span className="queued-mark">Queued</span>}
        </span>
        <span className="album-tile-title">{album.title}</span>
        <span className="album-tile-artist">{album.artist}</span>
        {line && <span className="album-tile-meta">{line}</span>}
      </Link>
    </li>
  )
}

// List row: small cover, title / artist, style, year, country, plays.
export function AlbumRow({ album, id }) {
  return (
    <li className="album-line" id={id}>
      <Link to={`/album/${album.id}`} className="album-line-link">
        <Cover src={album.coverUrl} size="mini" />
        <span className="album-line-main">
          <span className="album-line-title">
            <span className="album-line-title-text">{album.title}</span>
            {album.queuedAt && <span className="queued-mark queued-mark--inline">Queued</span>}
            {album.tags.slice(0, MAX_ROW_TAGS).map(t => <span key={t.id} className="tag-mark"><TagIcon size={10} />{t.name}</span>)}
            {album.tags.length > MAX_ROW_TAGS && (
              <span className="tag-mark" title={album.tags.slice(MAX_ROW_TAGS).map(t => t.name).join(', ')}>
                +{album.tags.length - MAX_ROW_TAGS}
              </span>
            )}
          </span>
          <span className="album-line-artist">{album.artist}</span>
        </span>
        <span className="album-line-cell album-line-style">{album.styles[0] ? facetLabel('style', album.styles[0]) : '—'}</span>
        <span className="album-line-cell album-line-year">{album.year ?? '—'}</span>
        <span className="album-line-cell album-line-country">{countryName(album.country) ?? '—'}</span>
        <span className="album-line-cell album-line-plays">{album.plays ? plural(album.plays, 'play') : '—'}</span>
      </Link>
    </li>
  )
}
