import { useEffect, useMemo, useRef, useState } from 'react'
import { AlbumCard, AlbumRow } from './cards'
import {
  FACETS, GROUPS, NO_FILTERS, SORTS, applyFacets, artistLetter, baseResults, facetCounts, facetLabel, groupAlbums,
  searchIndex, sortAlbums, tagList,
} from './browse'
import { shelfById } from './shelves'
import ManageTags from './ManageTags'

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
        <button type="button" className="link-button facet-more" onClick={() => setOpen(o => !o)} aria-expanded={open}>
          {open ? 'Show fewer' : `Show all ${counts.length}`}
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
  if (shelf) chips.push({ key: 'shelf', text: `Shelf: ${shelf.title.replace(/ · \d+$/, '')}`, clear: { shelf: null } })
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
          <button type="button" className="link-button" onClick={() => update({ shelf: null, ...NO_FILTERS })}>
            Clear all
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
            <button type="button" className="link-button" onClick={() => dialog.current.close()}>Close</button>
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
function BrowseView({ albums, state, update, onReload }) {
  const phone = useIsPhone()
  const index = useMemo(() => searchIndex(albums), [albums])
  const shelf = useMemo(() => (state.shelf ? shelfById(albums, state.shelf) : null), [albums, state.shelf])
  const base = useMemo(() => baseResults(albums, index, state), [albums, index, state])
  const allTags = useMemo(() => tagList(albums), [albums])
  const tagNames = useMemo(() => new Map(allTags), [allTags])
  const counts = useMemo(() => facetCounts(base, state, allTags), [base, state, allTags])
  const results = useMemo(() => {
    const filtered = applyFacets(base, state)
    return shelf && !state.sortChosen ? [...filtered].sort(shelf.sort) : sortAlbums(filtered, state.sort)
  }, [base, state, shelf])
  const groups = useMemo(() => groupAlbums(results, state.group), [results, state.group])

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
                  <ul className="album-lines">{g.items.map(a => <AlbumRow key={a.id} album={a} id={targetId(a)} />)}</ul>
                ) : (
                  <ul className="album-grid">{g.items.map(a => <AlbumCard key={a.id} album={a} id={targetId(a)} />)}</ul>
                )}
              </section>
            ))}
            {list && byArtist && phone && <JumpStrip letters={[...firstOfLetter.keys()]} />}
          </div>
        )}
      </div>
    </div>
  )
}

export default BrowseView
