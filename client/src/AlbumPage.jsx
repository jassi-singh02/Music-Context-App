import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import ShelfActions from './ShelfActions'
import LogForm from './LogForm'
import SourcePicker from './SourcePicker'
import Cover from './Cover'
import TagBox from './TagBox'
import Icon, { SpotifyIcon } from './icons'
import { SpotifyMatchLine } from './SpotifyMatch'
import { addTagToEntry, removeTagFromEntry } from './tags'
import MatchPanel from './MatchPanel'
import PlaysPanel from './PlaysPanel'
import RecsPanel from './RecsPanel'
import WriteupsPanel, { ReviewsPanel } from './WriteupsPanel'
import StatCards from './album/StatCards'
import Tracklist from './album/Tracklist'
import LinerNotes, { LinerSheet, SleeveStrip } from './album/LinerNotes'
import { useMediaQuery } from './useMediaQuery'
import ListeningCharts from './album/ListeningCharts'
import Diary from './album/Diary'
import { releaseDate } from './album/facts'
import { TabList, TabPanel } from './Tabs'
import { apiFetch } from './api'
import { inkStamp } from './inkStamp'
import { countryName, formatTimestamp, sourceLabel } from './shelf'

// The Listening log tab shows only for albums in the Collection (or archived
// ones, whose log is kept).
const TABS = [
  { id: 'album', label: 'Album' },
  { id: 'log', label: 'Listening log', needsEntry: true },
  { id: 'critics', label: 'Critics' },
  { id: 'context', label: 'Context' },
  { id: 'recs', label: 'Recommendations' },
]

const NARROW = '(max-width: 980px)'

const TIME_ZONE = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
})()

// One request per album page, kept out of the way of the page's first paint.
// Returns undefined while loading, then the value (or null on failure).
function useAlbumData(path, enabled = true) {
  const [state, setState] = useState({ path: null, value: undefined })
  useEffect(() => {
    if (!enabled) return undefined
    let cancelled = false
    apiFetch(path)
      .then(value => { if (!cancelled) setState({ path, value }) })
      .catch(() => { if (!cancelled) setState({ path, value: null }) }) // a source that fails just doesn't show
    return () => { cancelled = true }
  }, [path, enabled])
  return state.path === path ? state.value : undefined
}

// Any album the app knows, by album id: on your shelf or not.
function AlbumPage({ id }) {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const [data, setData] = useState(null) // { album, entry | null, log, tags, facts, trackPlays }
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [logOpen, setLogOpen] = useState(false)
  const logHead = useRef(null)
  const [editingSource, setEditingSource] = useState(false)
  const [confirmArchive, setConfirmArchive] = useState(false)
  // Below 980px the side column would fall under every tab, so phones get
  // the sleeve strip and its sheet instead (matches .album-body's breakpoint).
  const narrow = useMediaQuery(NARROW)
  const [sheetOpen, setSheetOpen] = useState(false)
  // Requested as soon as the page opens, so the Context and Critics tabs are ready when you get there.
  const [writeups, setWriteups] = useState({ status: 'loading' })
  const base = `/albums/${encodeURIComponent(id)}`
  const hasTracklist = data?.album?.tracklist?.length > 0
  const everyone = useAlbumData(`${base}/everyone`, hasTracklist)?.everyone
  const listening = useAlbumData(`${base}/listening?tz=${encodeURIComponent(TIME_ZONE)}`, Boolean(data))?.listening ?? null
  const discogs = useAlbumData(`${base}/discogs`, Boolean(writeups.data?.hasDiscogs))?.discogs ?? null

  // ?tab=reviews is the Critics tab's old name.
  const askedTab = searchParams.get('tab') === 'reviews' ? 'critics' : searchParams.get('tab')
  const tab = TABS.some(t => t.id === askedTab) ? askedTab : 'album'

  function load() {
    return apiFetch(base)
      .then(setData)
      .catch(err => setError(err.status === 404 ? 'This album isn’t in the app. Old links used shelf numbers; find it from the Collection.' : err.message))
  }

  useEffect(() => {
    load()
    let cancelled = false
    apiFetch(`${base}/writeups`)
      .then(result => { if (!cancelled) setWriteups({ status: 'done', data: result.writeups }) })
      .catch(err => { if (!cancelled) setWriteups({ status: 'error', error: err.message }) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  if (error) return <p className="status status--error" role="alert">{error}</p>
  if (!data) return <p className="status" aria-live="polite">Loading…</p>

  const { album, entry, log } = data
  const w = writeups.data
  // Fresh writeups win over the facts that came with the page (the first visit has none yet).
  const genres = w?.genres ?? data.facts?.genres ?? []
  const archived = Boolean(entry?.archivedAt)
  const setEntry = updated => setData(d => ({ ...d, entry: updated }))
  // Personal tags save at once (no Undo: adding one back is a click).
  const setTags = tags => setData(d => ({ ...d, tags }))
  const tabs = TABS.filter(t => !t.needsEntry || entry)
  // ?tab=log on an album that isn't in the Collection falls back to Album.
  const shownTab = tabs.some(t => t.id === tab) ? tab : 'album'

  function selectTab(next) {
    setSearchParams(next === 'album' ? {} : { tab: next }, { replace: true })
  }

  function handleChange(updated, { created, logged }) {
    if (created || !entry || logged) {
      load()
    } else {
      setEntry(updated)
    }
  }

  function openLog() {
    if (tab !== 'log') selectTab('log')
    setLogOpen(true)
    requestAnimationFrame(() => document.getElementById('log-title')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  // A fixed match points the entry at another album: follow it.
  function handleMatched(result) {
    navigate(`/album/${result.entry.album.id}${tab === 'album' ? '' : `?tab=${tab}`}`, { replace: true })
  }

  function handleArchive() {
    setBusy(true)
    apiFetch(`/shelf/${entry.id}/archive`, { method: 'POST' })
      .then(updated => { setEntry(updated); setConfirmArchive(false) })
      .catch(err => setError(err.message))
      .finally(() => setBusy(false))
  }

  function handleRestore() {
    setBusy(true)
    apiFetch(`/shelf/${entry.id}/restore`, { method: 'POST' })
      .then(updated => setEntry(updated))
      .catch(err => setError(err.message))
      .finally(() => setBusy(false))
  }

  // The year box shows the full first-release date once MusicBrainz has it.
  const released = releaseDate(w?.firstReleaseDate) || album.year
  const facts = [released, countryName(album.country), ...genres].filter(Boolean)

  // The liner notes: a side column on wide screens, a sheet on phones.
  const linerProps = { album, entry, archived, writeups: w, discogs, everyone, listening, genres, onLog: openLog }
  const linerRemove = entry && !archived && (
    <div className="liner-remove">
      {confirmArchive ? (
        <div className="confirm" role="group" aria-label="Remove from your Collection?">
          <span>It goes to the Archive: ratings, notes and log stay, and you can restore it.</span>
          <button type="button" className="btn btn--danger btn--sm" onClick={handleArchive} disabled={busy}>Remove from collection</button>
          <button type="button" className="btn btn--sm" onClick={() => setConfirmArchive(false)}>Keep</button>
        </div>
      ) : (
        <button type="button" className="k-tool k-tool--quiet" onClick={() => setConfirmArchive(true)}>
          <Icon name="archive" size={14} />Remove from collection
        </button>
      )}
    </div>
  )
  // The Spotify match: any album, once this server has a Spotify key.
  const spotifyLine = data.spotifyConfigured && (
    <SpotifyMatchLine album={album} onChange={state => setData(d => ({ ...d, album: { ...d.album, ...state } }))} />
  )
  const linerFoot = (entry || spotifyLine) && (
    <>
      {entry && <div className="foot-source">
        {editingSource ? (
          <SourcePicker
            entry={entry}
            skipLabel="Cancel"
            onSaved={updated => { setEntry(updated); setEditingSource(false) }}
            onSkip={() => setEditingSource(false)}
          />
        ) : (
          <>
            <span className="source-stamp">{sourceLabel(entry.sourceType)}</span>
            <span className="foot-text">
              {entry.sourceDetail && <>{entry.sourceDetail} · </>}
              {entry.captureNote && <span className="capture-note">“{entry.captureNote}” · </span>}
              {entry.addedAt && <>added {new Date(entry.addedAt).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}</>}
            </span>
            <button type="button" className="k-icon k-icon--sm" onClick={() => setEditingSource(true)} aria-label="Edit where it came from" title="Edit">
              <Icon name="edit" size={14} />
            </button>
          </>
        )}
      </div>}
      {spotifyLine}
      {entry && <PlaysPanel key={`plays-${entry.id}`} entry={entry} onEntry={() => load()} />}
    </>
  )

  return (
    <article className="album-page">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link to="/">Collection</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Album</span>
      </nav>

      {archived && (
        <div className="archived-banner" role="status">
          Removed from your Collection: hidden from every list, with everything kept. <Link to="/archive">Archive</Link>
          <button type="button" className="button" onClick={handleRestore} disabled={busy}>Restore</button>
        </div>
      )}

      <header className="album-top">
        <div className="album-plate">
          <Cover src={album.coverUrl} size="plate" />
        </div>
        <div className="album-top-text">
          <h2 className="album-page-title">{album.title}</h2>
          <p className="album-page-artist">{album.artist}</p>
          {album.performers && <p className="album-page-performers">{album.performers}</p>}
          {facts.length > 0 && (
            <ul className="facts" aria-label="Released, country and genres">
              {facts.map(f => <li key={f} className="fact">{f}</li>)}
            </ul>
          )}
          <ul className="status-pills" aria-label="Status">
            {album.verified
              ? <li className="status-pill status-pill--ok"><i aria-hidden="true">✓</i>Verified</li>
              : <li className="status-pill status-pill--warn"><i aria-hidden="true">!</i>Unverified match</li>}
            {entry?.queued && <li className="status-pill status-pill--accent"><i aria-hidden="true">+</i>In Queue since {formatTimestamp(entry.queuedAt)}</li>}
            {entry && !archived && !entry.queued && <li className="status-pill status-pill--ok"><i aria-hidden="true">●</i>In your Collection</li>}
          </ul>
          {entry && !archived && (
            <TagBox
              key={entry.id}
              tags={data.tags || []}
              label="Your tags"
              onAdd={tag => addTagToEntry(entry.id, tag.name).then(setTags)}
              onRemove={tag => removeTagFromEntry(entry.id, tag.id).then(setTags)}
            />
          )}
        </div>
      </header>

      <StatCards album={album} entry={entry} trackPlays={data.trackPlays} listening={listening} ratings={w?.ratings} />

      <div className="album-actions">
        {album.spotifyUrl && (
          <a className="spotify-button" href={album.spotifyUrl} target="_blank" rel="noreferrer">
            <SpotifyIcon />{album.spotifyId ? 'Play on Spotify' : 'Search Spotify'}<span className="visually-hidden"> (opens Spotify)</span>
          </a>
        )}
        {!archived && (
          <ShelfActions
            key={entry?.id ?? `album-${album.id}`}
            entry={entry}
            pick={entry ? undefined : { source: 'album', id: album.id }}
            label={album.title}
            onChange={handleChange}
            onLog={entry ? openLog : undefined}
          />
        )}
      </div>
      {!entry && <p className="shelf-note">Not in your Collection yet.</p>}
      {narrow && <SleeveStrip {...linerProps} onOpen={() => setSheetOpen(true)} />}

      <div className="album-body">
        <div className="album-main">
          <TabList tabs={tabs} current={shownTab} onSelect={selectTab} label="Album sections" />

          {shownTab === 'log' && entry && (
            <TabPanel id="log">
              <section className="album-section album-section--first" aria-labelledby="log-title">
                <div className="album-section-head" ref={logHead}>
                  <h3 className="album-section-title" id="log-title">Your history with it</h3>
                  {!logOpen && (
                    <button type="button" className="btn btn--accent btn--sm" onClick={openLog}>
                      <Icon name="plus" size={14} />{log.length > 0 ? 'Add new thoughts' : 'Log a listen'}
                    </button>
                  )}
                </div>
                {logOpen && (
                  <LogForm
                    title={log.length > 0 ? 'New entry (earlier ones stay)' : null}
                    submitLabel="Log it"
                    queued={entry.queued}
                    onCancel={() => setLogOpen(false)}
                    onSubmit={(fields, { keepInQueue }) =>
                      apiFetch(`/shelf/${entry.id}/log`, { method: 'POST', body: { ...fields, keepInQueue } }).then(() => {
                        inkStamp(logHead.current, 'Logged', { align: 'end' })
                        setLogOpen(false)
                        return load()
                      })
                    }
                  />
                )}
                <ListeningCharts listening={listening} log={log} trackCount={album.tracklist?.length || 0} />
                <div className="album-section-head diary-head">
                  <h4 className="sub-title">Entries</h4>
                  {log.length > 0 && <span className="sub-meta">{log.length} {log.length === 1 ? 'entry' : 'entries'} · newest first</span>}
                </div>
                <Diary log={log} onChange={load} />
              </section>
            </TabPanel>
          )}

          {shownTab === 'album' && (
            <TabPanel id="album">
              {entry && !album.verified && !archived && <MatchPanel key={entry.id} entry={entry} onMatched={handleMatched} />}
              {hasTracklist
                ? <Tracklist tracks={album.tracklist} trackPlays={data.trackPlays} everyone={everyone} startWith={w?.startWith} />
                : <p className="status">No tracklist for this album yet.</p>}
            </TabPanel>
          )}

          {shownTab === 'critics' && (
            <TabPanel id="reviews">
              <ReviewsPanel state={writeups} discogs={discogs} />
            </TabPanel>
          )}

          {shownTab === 'context' && (
            <TabPanel id="context">
              <WriteupsPanel state={writeups} discogs={discogs} />
            </TabPanel>
          )}

          {shownTab === 'recs' && (
            <TabPanel id="recs">
              <RecsPanel key={album.id} album={album} />
            </TabPanel>
          )}
        </div>

        {!narrow && <LinerNotes {...linerProps} after={linerRemove}>{linerFoot}</LinerNotes>}
      </div>

      {narrow && sheetOpen && (
        <LinerSheet album={album} onClose={() => { setSheetOpen(false); setEditingSource(false); setConfirmArchive(false) }}>
          <LinerNotes {...linerProps} inSheet after={linerRemove}>{linerFoot}</LinerNotes>
        </LinerSheet>
      )}
    </article>
  )
}

// Keyed by id, so another album starts from a clean page.
function AlbumRoute() {
  const { id } = useParams()
  return <AlbumPage key={id} id={id} />
}

export default AlbumRoute
