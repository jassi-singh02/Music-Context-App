import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { AlbumCard, AlbumRow } from './cards'
import {
  FACETS, GROUPS, NO_FILTERS, SORTS, applyFacets, artistLetter, baseResults, browseSearch, describeFilters, facetCounts,
  facetLabel, filtersKey, filtersOf, groupAlbums, searchIndex, sortAlbums, tagList,
} from './browse'
import { createShelf, deleteShelf, updateShelf } from '../savedShelves'
import { UndoToast } from '../RecCard'

const TOAST_MS = 8000 // as long as the other Undo toasts
import { shelfById } from './shelves'
import ManageTags from './ManageTags'
import Icon, { CloseButton } from '../icons'

const FACET_PREVIEW = 8

function useIsPhone() {
  const query = '(max-width: 600px)'
  const [phone, setPhone] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const onChange = () => setPhone(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return phone
}

// Tags (matchAll) list every tag, a 0 greyed out and unclickable unless
// already ticked, and end with Manage tags.
function FacetGroup({ facet, counts, selected, onToggle, tagNames, onTagsChanged }) {
  const [open, setOpen] = useState(false)
  // Ticked values always show, even past the preview.
  const shown = open ? counts : counts.filter((c, i) => i < FACET_PREVIEW || selected.includes(c[0]))
  if (!counts.length && !selected.length) return null
  return (
    <fieldset className="facet">
      <legend className="facet-legend">
        {facet.label}{facet.matchAll && <span className="facet-hint"> · match all</span>}
      </legend>
      <ul>
        {shown.map(([value, count]) => {
          const ticked = selected.includes(value)
          const empty = count === 0 && !ticked
          return (
            <li key={value}>
              <label className={`facet-option${empty ? ' facet-option--empty' : ''}`}>
                <input type="checkbox" checked={ticked} disabled={empty} onChange={() => onToggle(facet.key, value)} />
                <span className="facet-name">{facetLabel(facet.key, value, tagNames)}</span>
                <span className="facet-count">{count}</span>
              </label>
            </li>
          )
        })}
      </ul>
      {counts.length > FACET_PREVIEW && (
        <button type="button" className="k-more facet-more" onClick={() => setOpen(o => !o)} aria-expanded={open}>
          {open ? 'Show fewer' : `Show all ${counts.length}`}
          <span className={`k-more-chev${open ? ' is-open' : ''}`} aria-hidden="true"><Icon name="chevron" size={12} /></span>
        </button>
      )}
      {facet.matchAll && <ManageTags onChanged={onTagsChanged} />}
    </fieldset>
  )
}

function Facets({ counts, state, onToggle, tagNames, onTagsChanged }) {
  return FACETS.map(f => (
    <FacetGroup key={f.key} facet={f} counts={counts[f.key]} selected={state[f.key]} onToggle={onToggle}
      tagNames={tagNames} onTagsChanged={onTagsChanged} />
  ))
}

function ActiveChips({ state, shelf, update, tagNames }) {
  const chips = []
  if (shelf) chips.push({ key: 'shelf', text: `Shelf: ${shelf.title}`, clear: { shelf: null } })
  for (const f of FACETS) {
    for (const v of state[f.key]) {
      chips.push({ key: `${f.key}:${v}`, text: facetLabel(f.key, v, tagNames), clear: { [f.key]: state[f.key].filter(x => x !== v) } })
    }
  }
  if (!chips.length) return null
  return (
    <ul className="chips active-chips" aria-label="Active filters">
      {chips.map(c => (
        <li key={c.key}>
          <button type="button" className="chip chip--remove" onClick={() => update(c.clear)}>
            {c.text} <span aria-hidden="true">×</span><span className="visually-hidden"> (remove filter)</span>
          </button>
        </li>
      ))}
      {chips.length > 1 && (
        <li>
          <button type="button" className="k-tool k-tool--sm" onClick={() => update({ shelf: null, ...NO_FILTERS })}>
            <Icon name="close" size={13} />Clear all
          </button>
        </li>
      )}
    </ul>
  )
}

// Phone: the filters in a bottom sheet (a modal dialog, so focus stays inside).
function FilterSheet({ counts, state, onToggle, resultCount, tagNames, onTagsChanged }) {
  const dialog = useRef(null)
  const active = FACETS.reduce((n, f) => n + state[f.key].length, 0)
  return (
    <>
      <button type="button" className="chip chip--button" onClick={() => dialog.current.showModal()}>
        Filters{active > 0 ? ` · ${active}` : ''}
      </button>
      <dialog ref={dialog} className="filter-sheet" aria-labelledby="filter-sheet-title"
        onClick={e => { if (e.target === dialog.current) dialog.current.close() }}>
        <div className="filter-sheet-body">
          <div className="filter-sheet-head">
            <h3 className="shelf-title" id="filter-sheet-title">Filters</h3>
            <CloseButton onClick={() => dialog.current.close()} />
          </div>
          <Facets counts={counts} state={state} onToggle={onToggle} tagNames={tagNames} onTagsChanged={onTagsChanged} />
        </div>
        <div className="filter-sheet-foot">
          <button type="button" className="button button--primary" onClick={() => dialog.current.close()}>
            Show {resultCount.toLocaleString()} {resultCount === 1 ? 'album' : 'albums'}
          </button>
        </div>
      </dialog>
    </>
  )
}

const MAX_SHELF_NAME = 60
const shelfQuery = s => browseSearch({ ...s.filters, sort: s.sort, sortChosen: true, saved: s.id })

// Saved shelves (R6e): "Save as shelf" (or "Pin as shelf" for one tag alone)
// whenever a filter is on; "Saved as …" when those rules are already a
// shelf; and, on a shelf opened from its row, "Update shelf" after changes.
// Search text, group and layout aren't saved; a built-in shelf's view can't
// be saved (its rule isn't a filter).
// onSaved(shelf) after a new shelf is saved (the page shows an Undo toast).
function ShelfBar({ state, savedShelves, tagNames, update, onReload, onSaved }) {
  const [name, setName] = useState(null) // the name being typed, or null
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const filters = filtersOf(state)
  const key = JSON.stringify(filters)
  const hasRules = key !== '{}'
  const current = state.saved ? savedShelves.find(s => s.id === state.saved) ?? null : null
  const duplicate = savedShelves.find(s => filtersKey(s.filters) === key && s.id !== current?.id)
  const onlyTag = Object.keys(filters).length === 1 && filters.tag?.length === 1

  if (state.shelf) return null

  function run(work) {
    setBusy(true)
    setError('')
    return work()
      .catch(err => { setError(err.message); if (err.status === 409) onReload() })
      .finally(() => setBusy(false))
  }

  function save(shelf) {
    return run(async () => {
      const { shelf: saved } = await createShelf(shelf)
      setName(null)
      await onReload()
      update({ saved: saved.id, sort: saved.sort, sortChosen: true })
      onSaved(saved)
    })
  }

  if (current) {
    const changed = filtersKey(current.filters) !== key || current.sort !== state.sort
    return (
      <div className="shelf-bar" role="group" aria-label="Saved shelf">
        <span className="shelf-bar-label">Shelf: <strong>{current.name}</strong></span>
        {changed && !hasRules && <span className="shelf-bar-note">A shelf needs at least one filter.</span>}
        {changed && hasRules && duplicate && (
          <span className="shelf-bar-note">Same rules as <Link to={`/${shelfQuery(duplicate)}`}>“{duplicate.name}”</Link></span>
        )}
        {changed && hasRules && !duplicate && (
          <button type="button" className="button button--primary" disabled={busy}
            onClick={() => run(async () => { await updateShelf(current.id, { filters, sort: state.sort }); await onReload() })}>
            Update shelf
          </button>
        )}
        {changed && (
          <button type="button" className="button" disabled={busy}
            onClick={() => update({ ...NO_FILTERS, ...current.filters, sort: current.sort, sortChosen: true })}>
            Undo changes
          </button>
        )}
        {error && <span className="status status--error" role="alert">{error}</span>}
      </div>
    )
  }

  if (!hasRules) return null
  if (duplicate) {
    return (
      <div className="shelf-bar">
        <span className="shelf-bar-note">Saved as <Link to={`/${shelfQuery(duplicate)}`}>“{duplicate.name}”</Link></span>
      </div>
    )
  }
  if (name !== null) {
    const sort = state.sortChosen ? state.sort : 'added'
    return (
      <form className="shelf-bar" onSubmit={e => { e.preventDefault(); save({ name, filters, sort }) }}>
        <label className="shelf-bar-name">
          <span>Shelf name</span>
          <input className="text-input" value={name} maxLength={MAX_SHELF_NAME} autoFocus required
            onChange={e => setName(e.target.value)} disabled={busy} />
        </label>
        <button type="submit" className="button button--primary" disabled={busy || !name.trim()}>Save shelf</button>
        <button type="button" className="button" onClick={() => setName(null)} disabled={busy}>Cancel</button>
        <span className="shelf-bar-note">
          Sorted by {SORTS.find(([v]) => v === sort)?.[1].toLowerCase()}; it sits after Queue on the Shelves page.
        </span>
        {error && <span className="status status--error" role="alert">{error}</span>}
      </form>
    )
  }
  return (
    <div className="shelf-bar">
      {onlyTag ? (
        <button type="button" className="button" disabled={busy}
          onClick={() => save({ name: (tagNames.get(filters.tag[0]) || 'Tag').slice(0, MAX_SHELF_NAME), filters, sort: 'tagged' })}>
          <Icon name="pin" size={14} />Pin as shelf
        </button>
      ) : (
        <button type="button" className="button" disabled={busy}
          onClick={() => setName(describeFilters(filters, tagNames).slice(0, MAX_SHELF_NAME))}>
          <Icon name="save" size={14} />Save as shelf
        </button>
      )}
      {error && <span className="status status--error" role="alert">{error}</span>}
    </div>
  )
}

function Select({ label, value, options, onChange }) {
  return (
    <label className="browse-select">
      <span>{label}</span>
      <select value={value} onChange={e => onChange(e.target.value)}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  )
}

// A–Z jump strip for list views ordered by artist.
function JumpStrip({ letters }) {
  function jump(letter) {
    const el = document.getElementById(`letter-${letter}`)
    if (el) {
      el.scrollIntoView({ block: 'start' })
      el.querySelector('a')?.focus({ preventScroll: true })
    }
  }
  return (
    <nav className="jump-strip" aria-label="Jump to artist letter">
      {letters.map(l => <button type="button" key={l} onClick={() => jump(l)}>{l}</button>)}
    </nav>
  )
}

// onReload(): the Collection changed (tags renamed, merged or deleted).
function BrowseView({ albums, savedShelves = [], state, update, onReload }) {
  const phone = useIsPhone()
  // "Saved … to your Shelves" with View and Undo, after Save / Pin as shelf.
  const [toast, setToast] = useState(null) // { text, link, shelf }
  const toastTimer = useRef(null)
  useEffect(() => () => clearTimeout(toastTimer.current), [])

  function showToast(next) {
    clearTimeout(toastTimer.current)
    setToast(next)
    if (next) toastTimer.current = setTimeout(() => setToast(null), TOAST_MS)
  }

  function shelfSaved(shelf) {
    showToast({
      text: `Saved “${shelf.name}” to your Shelves.`,
      link: <Link className="toast-link" to="/" onClick={() => showToast(null)}>View</Link>,
      shelf,
    })
  }

  // Undo: the shelf goes; you stay in Browse all with the same filters.
  function undoSave() {
    const { shelf } = toast
    showToast(null)
    deleteShelf(shelf.id)
      .then(() => {
        if (state.saved === shelf.id) update({ saved: null })
        return onReload()
      })
      .catch(err => showToast({ text: `Couldn’t undo: ${err.message}`, link: null, shelf }))
  }
  const index = useMemo(() => searchIndex(albums), [albums])
  const shelf = useMemo(() => (state.shelf ? shelfById(albums, state.shelf) : null), [albums, state.shelf])
  const base = useMemo(() => baseResults(albums, index, state), [albums, index, state])
  const allTags = useMemo(() => tagList(albums), [albums])
  const tagNames = useMemo(() => new Map(allTags), [allTags])
  const counts = useMemo(() => facetCounts(base, state, allTags), [base, state, allTags])
  const results = useMemo(() => {
    const filtered = applyFacets(base, state)
    return shelf && !state.sortChosen ? [...filtered].sort(shelf.sort) : sortAlbums(filtered, state.sort, { tagIds: state.tag })
  }, [base, state, shelf])
  const groups = useMemo(() => groupAlbums(results, state.group), [results, state.group])
  const allQueued = results.length > 0 && results.every(a => a.queuedAt)

  const byArtist = state.group === 'artist' || (state.group === 'none' && state.sort === 'artist')
  const list = state.layout === 'list'
  // The first album under each letter is the jump target.
  const firstOfLetter = new Map()
  if (byArtist) for (const a of results) { const l = artistLetter(a.artist); if (!firstOfLetter.has(l)) firstOfLetter.set(l, a.id) }
  const targetId = a => (byArtist && firstOfLetter.get(artistLetter(a.artist)) === a.id ? `letter-${artistLetter(a.artist)}` : undefined)

  // A picked tag that was merged follows into its new tag; a deleted one drops out.
  function tagsChanged({ goneId, replacedBy } = {}) {
    const gone = goneId && String(goneId)
    if (gone && state.tag.includes(gone)) {
      const next = state.tag.filter(v => v !== gone)
      if (replacedBy && !next.includes(String(replacedBy))) next.push(String(replacedBy))
      update({ tag: next })
    }
    onReload?.()
  }

  function toggle(key, value) {
    const current = state[key]
    update({ [key]: current.includes(value) ? current.filter(v => v !== value) : [...current, value] })
  }

  return (
    <div className={`browse${phone ? '' : ' browse--rail'}`}>
      {!phone && (
        <aside className="browse-rail" aria-label="Filters">
          <Facets counts={counts} state={state} onToggle={toggle} tagNames={tagNames} onTagsChanged={tagsChanged} />
        </aside>
      )}
      <div className="browse-main">
        <div className="browse-toolbar">
          {phone && <FilterSheet counts={counts} state={state} onToggle={toggle} resultCount={results.length}
            tagNames={tagNames} onTagsChanged={tagsChanged} />}
          <Select label="Group by" value={state.group} options={GROUPS} onChange={group => update({ group })} />
          <Select label="Sort" value={shelf && !state.sortChosen ? 'shelf' : state.sort}
            options={shelf && !state.sortChosen ? [['shelf', 'Shelf order'], ...SORTS] : SORTS}
            onChange={sort => update({ sort, sortChosen: true })} />
          <div className="choices" role="group" aria-label="Layout">
            {[['grid', 'Grid'], ['list', 'List']].map(([v, text]) => (
              <button key={v} type="button" className={`choice${state.layout === v ? ' choice--on' : ''}`}
                aria-pressed={state.layout === v} onClick={() => update({ layout: v })}>
                {text}
              </button>
            ))}
          </div>
        </div>
        <ActiveChips state={state} shelf={shelf} update={update} tagNames={tagNames} />
        {/* Remounted when the filters change, which closes an open name box. */}
        <ShelfBar key={filtersKey(state)} state={state} savedShelves={savedShelves} tagNames={tagNames} update={update} onReload={onReload}
          onSaved={shelfSaved} />
        <p className="browse-count" aria-live="polite">
          {results.length === albums.length
            ? `${albums.length.toLocaleString()} albums`
            : `Showing ${results.length.toLocaleString()} of ${albums.length.toLocaleString()}`}
        </p>

        {results.length === 0 ? (
          <p className="status shelf-empty">
            Nothing matches{state.q ? ` “${state.q}”` : ''}. Try fewer filters or another spelling.
          </p>
        ) : (
          <div className={`browse-results${list && byArtist && phone ? ' browse-results--strip' : ''}`}>
            {groups.map(g => (
              <section key={g.key} className="browse-group" aria-label={g.label ?? undefined}>
                {g.label && <h3 className="browse-group-title">{g.label} <span className="shelf-count">· {g.items.length}</span></h3>}
                {list ? (
                  <ul className="album-lines">{g.items.map(a => <AlbumRow key={a.id} album={a} id={targetId(a)} showQueued={!allQueued} />)}</ul>
                ) : (
                  <ul className="album-grid">{g.items.map(a => <AlbumCard key={a.id} album={a} id={targetId(a)} showQueued={!allQueued} />)}</ul>
                )}
              </section>
            ))}
            {list && byArtist && phone && <JumpStrip letters={[...firstOfLetter.keys()]} />}
          </div>
        )}
        <UndoToast toast={toast} onUndo={undoSave} />
      </div>
    </div>
  )
}

export default BrowseView
