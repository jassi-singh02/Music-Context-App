import { Link } from 'react-router'
import Cover from '../Cover'
import { DateBlock, DiaryLine } from '../album/Diary'

// One day's entries for one album: the calendar page, the cover on a small
// plate, the album (the whole card opens it), then each entry's note and
// stamp with Edit / Delete (the album page's DiaryLine).
function ReviewCard({ group, onChange, onError }) {
  const { album, albumId, listenedOn, entries } = group
  return (
    <li className="review-card row-link">
      <DateBlock iso={listenedOn} />
      <span className="review-plate"><Cover src={album.coverUrl} /></span>
      <div className="review-main">
        <p className="result-title">
          <Link className="row-link-target" to={`/album/${albumId}`}>{album.title}</Link>
        </p>
        <p className="result-artist">
          {album.artist}
          {album.year && <span className="review-year"> · {album.year}</span>}
        </p>
        <div className="review-lines">
          {entries.map(e => <DiaryLine key={e.id} item={e} onChange={onChange} onError={onError} />)}
        </div>
      </div>
    </li>
  )
}

export default ReviewCard
