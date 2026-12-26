// What Browse all and the mood map share: the filters over the Collection,
// and the note after a shelf is saved.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { NO_FILTERS, baseResults, facetCounts, searchIndex, tagList } from './browse'
import { shelfById } from './shelves'
import { deleteShelf } from '../savedShelves'

const TOAST_MS = 8000 // as long as the other Undo toasts

export function useIsPhone() {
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

// base: the albums after the search text and a built-in shelf, before the
// filters. rail: everything FilterRail needs.
export function useFilters({ albums, state, update, onReload }) {
  const index = useMemo(() => searchIndex(albums), [albums])
  const shelf = useMemo(() => (state.shelf ? shelfById(albums, state.shelf) : null), [albums, state.shelf])
  const base = useMemo(() => baseResults(albums, index, state), [albums, index, state])
  const allTags = useMemo(() => tagList(albums), [albums])
  const tagNames = useMemo(() => new Map(allTags), [allTags])
  const counts = useMemo(() => facetCounts(base, state, allTags), [base, state, allTags])
  const allCounts = useMemo(() => facetCounts(albums, NO_FILTERS, allTags), [albums, allTags])

  function toggle(key, value) {
    const current = state[key]
    update({ [key]: current.includes(value) ? current.filter(v => v !== value) : [...current, value] })
  }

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

  const rail = { all: allCounts, counts, state, onToggle: toggle, tagNames, onTagsChanged: tagsChanged }
  return { base, shelf, tagNames, counts, allCounts, toggle, rail }
}

// "Saved … to your Shelves" with View and Undo, after Save or Pin as shelf.
export function useShelfToast({ state, update, onReload }) {
  const [toast, setToast] = useState(null) // { text, link, shelf }
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])

  function show(next) {
    clearTimeout(timer.current)
    setToast(next)
    if (next) timer.current = setTimeout(() => setToast(null), TOAST_MS)
  }

  function shelfSaved(shelf) {
    show({
      text: `Saved “${shelf.name}” to your Shelves.`,
      link: <Link className="toast-link" to="/" onClick={() => show(null)}>View</Link>,
      shelf,
    })
  }

  // Undo: the shelf goes; you stay where you are with the same filters.
  function undoSave() {
    const { shelf } = toast
    show(null)
    deleteShelf(shelf.id)
      .then(() => {
        if (state.saved === shelf.id) update({ saved: null })
        return onReload()
      })
      .catch(err => show({ text: `Couldn’t undo: ${err.message}`, link: null, shelf }))
  }

  return { toast, undoSave, shelfSaved }
}
