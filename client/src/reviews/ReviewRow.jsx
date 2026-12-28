import Cover from '../Cover'
import { DateBlock } from '../album/Diary'
import { formatRating } from '../shelf'
import { entryDay, listensIn, notePreview, shownEntry } from './reviewFilters'

const LISTENS_SHOWN = 3

function shortDay(iso, withYear) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}) })
}

// With months picked, an album whose review is from another time says when
// you logged it in these ones: "Logged Nov 8".
function loggedThen(item, f) {
  if (!f.from) return ''
  const days = listensIn(item, f)
  if (days.includes(shownEntry(item).listenedOn)) return ''
  const withYear = f.from.slice(0, 4) !== (f.to ?? f.from).slice(0, 4)
  const more = days.length - LISTENS_SHOWN
  return `Logged ${days.slice(0, LISTENS_SHOWN).map(d => shortDay(d, withYear)).join(', ')}${more > 0 ? ` and ${more} more` : ''}`
}

// One album: its review, with the first two lines of the note, or a slim row
// when it has a rating and no review. The whole row opens the pop-up. Cells
// sit in the header's columns.
function ReviewRow({ item, f, onOpen }) {
  const { album, albumId, review, latest } = item
  const entry = shownEntry(item)
  const day = entryDay(entry)
  const then = loggedThen(item, f)
  const title = (
    <button type="button" id={`review-${albumId}`} className="row-link-target" aria-haspopup="dialog" onClick={() => onOpen(albumId)}>
      {album.title}
    </button>
  )
  const released = <span className="review-released">{album.year ?? <span aria-hidden="true">—</span>}</span>
  // On phones the Released column folds into this line.
  const year = album.year && <span className="review-row-year"> · {album.year}</span>

  if (!review) {
    return (
      <li className="review-row review-row--slim row-link">
        <span className="slim-date">{shortDay(day, Number(day.slice(0, 4)) !== new Date().getFullYear())}</span>
        <span className="slim-cover"><Cover src={album.coverUrl} /></span>
        <p className="slim-main">
          {title} <span className="slim-artist">· {album.artist}{year}{then && ` · ${then}`}</span>
        </p>
        {released}
        <span className="slim-rating" aria-label={`Rated ${formatRating(entry.rating)} out of 10`}>{formatRating(entry.rating)}</span>
      </li>
    )
  }
  return (
    <li className="review-row row-link">
      <DateBlock iso={day} written={!entry.listenedOn} />
      <span className="review-plate"><Cover src={album.coverUrl} /></span>
      <div className="review-main">
        <p className="result-title">{title}</p>
        <p className="result-artist">{album.artist}{year}{then && <span className="review-then"> · {then}</span>}</p>
      </div>
      {released}
      <p className="review-note">{notePreview(entry.note, f.q)}</p>
      <Stamp entry={entry} />
      <NowRating review={review} latest={latest} />
    </li>
  )
}

export function Stamp({ entry }) {
  return (
    <span className="stamp" role="img" aria-label={`Rated ${formatRating(entry.rating)} out of 10`}>{formatRating(entry.rating)}<small>/10</small></span>
  )
}

// "now 8": the album has been rated differently since its review.
export function NowRating({ review, latest }) {
  if (!review || latest.rating === review.rating) return null
  return <span className="review-now">now <b>{formatRating(latest.rating)}</b></span>
}

export default ReviewRow
