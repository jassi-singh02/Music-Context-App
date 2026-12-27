import { Link } from 'react-router'
import Cover from '../Cover'
import { DateBlock, DiaryLine } from '../album/Diary'

// One day's entries for one album, in the header's columns: the calendar
// page, the cover on a small plate, album and artist (the whole row opens
// it), the release year, then each entry's stamp and Edit / Delete, with its
// note underneath (the album page's DiaryLine). A second entry that day
// gets a line of its own below.
function ReviewRow({ group, onChange, onError }) {
  const { album, albumId, listenedOn, entries } = group
  return (
    <li className="review-row row-link">
      <DateBlock iso={listenedOn} />
      <span className="review-plate"><Cover src={album.coverUrl} /></span>
      <div className="review-main">
        <p className="result-title">
          <Link className="row-link-target" to={`/album/${albumId}`}>{album.title}</Link>
        </p>
        <p className="result-artist">
          {album.artist}
          {/* On phones the Released column folds into this line. */}
          {album.year && <span className="review-row-year"> · {album.year}</span>}
        </p>
      </div>
      <span className="review-released">{album.year ?? <span aria-hidden="true">—</span>}</span>
      {entries.map(e => <DiaryLine key={e.id} item={e} onChange={onChange} onError={onError} />)}
    </li>
  )
}

export default ReviewRow
