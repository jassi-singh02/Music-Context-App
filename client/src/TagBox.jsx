import { useEffect, useId, useRef, useState } from 'react'
import { checkTag, fetchTags } from './tags'
import TagIcon from './TagIcon'

// Loose match for suggestions only (the server's key decides what's the same
// tag): case, spaces, hyphens, apostrophes, periods, underscores and Latin
// accents ignored.
const loose = s => s.normalize('NFD').replace(/(\p{Script=Latin})\p{M}+/gu, '$1').toLowerCase()
  .replace(/[\s\-‐‑‒–—―'’‘ʼ`´._]/gu, '')

// Personal tags for one album: chips with ×, and a box with a list of tags
// you've used (its own list, drawn under the box, not the browser's).
// Typing a new name checks it first: the same tag under another spelling
// ("lo fi" for "Lo-Fi") is reused; a close one asks "Did you mean …?". A
// comma adds several at once.
//
// tags: [{ id?, name, key? }]. onAdd({ id?, name, key }) and onRemove(tag)
// return promises; the parent owns the list (saved at once on the album
// page, kept until Collect in the Collect form).
function TagBox({ tags, onAdd, onRemove, label = 'Tags', disabled = false }) {
  const id = useId()
  const input = useRef(null)
  const [text, setText] = useState('')
  const [options, setOptions] = useState([])
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [prompt, setPrompt] = useState(null) // { name, key, suggestion, rest, seen }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    fetchTags().then(list => { if (live) setOptions(list) }).catch(() => {})
    return () => { live = false }
  }, [])

  const refreshOptions = () => fetchTags().then(setOptions).catch(() => {})
  const chosen = (tagId, key) => tags.some(t => (tagId && t.id === tagId) || (key && t.key === key))
  const chosenByName = name => tags.some(t => loose(t.name) === loose(name))

  // Suggestions: tags not on this album whose name contains what's typed
  // (the last comma-separated part), names starting with it first.
  const query = loose(text.split(',').pop())
  const matches = options
    .filter(o => !chosen(o.id) && !chosenByName(o.name) && loose(o.name).includes(query))
    .sort((a, b) => Number(!loose(a.name).startsWith(query)) - Number(!loose(b.name).startsWith(query)))
  const alreadyAdded = query && tags.find(t => loose(t.name) === query)
  const showList = open && !prompt && (matches.length > 0 || alreadyAdded)

  // Checks and adds names in order; stops at the first that needs an answer.
  async function addNames(names, seen = new Set()) {
    for (let i = 0; i < names.length; i++) {
      const result = await checkTag(names[i])
      if (seen.has(result.key)) continue
      if (result.existing) {
        if (!chosen(result.existing.id, result.key)) await onAdd({ ...result.existing, key: result.key })
      } else if (result.suggestion) {
        setPrompt({ name: result.name, key: result.key, suggestion: result.suggestion, rest: names.slice(i + 1), seen })
        return
      } else if (!chosen(null, result.key)) {
        await onAdd({ name: result.name, key: result.key })
      }
      seen.add(result.key)
    }
    refreshOptions()
  }

  function run(work) {
    setBusy(true)
    setError('')
    return work()
      .catch(err => setError(err.message))
      .finally(() => setBusy(false))
  }

  function submit(value = text) {
    const names = value.split(',').map(s => s.trim()).filter(Boolean)
    if (!names.length) return
    setText('')
    setActive(-1)
    run(() => addNames(names))
  }

  // A suggestion picked: it replaces the part being typed.
  function pick(option) {
    const parts = text.split(',')
    parts[parts.length - 1] = option.name
    submit(parts.join(','))
    input.current?.focus()
  }

  function answer(useSuggestion) {
    const { name, key, suggestion, rest, seen } = prompt
    setPrompt(null)
    run(async () => {
      if (useSuggestion) {
        if (!chosen(suggestion.id)) await onAdd(suggestion)
      } else {
        await onAdd({ name, key })
      }
      seen.add(key)
      await addNames(rest, seen)
    })
  }

  function onKeyDown(e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) { setOpen(true); return }
      if (!matches.length) return
      // Cycles through the options and back to the box itself (-1).
      const n = matches.length
      setActive(i => {
        const next = i + (e.key === 'ArrowDown' ? 1 : -1)
        return next >= n ? -1 : next < -1 ? n - 1 : next
      })
    } else if (e.key === 'Enter') {
      e.preventDefault() // never submits the surrounding Collect form
      if (showList && active >= 0 && matches[active]) pick(matches[active])
      else submit()
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault()
        e.stopPropagation() // don't close a dialog around the box
        setOpen(false)
        setActive(-1)
      }
    }
  }

  function remove(tag) {
    run(() => onRemove(tag))
  }

  const listId = `${id}-list`
  const optionId = i => `${id}-option-${i}`

  return (
    <div className="tag-box">
      {tags.length > 0 && (
        <ul className="chips tag-chips" aria-label={label}>
          {tags.map(tag => (
            <li key={tag.id ?? tag.key} className="chip tag-chip">
              <TagIcon />
              <span>{tag.name}</span>
              <button type="button" className="tag-chip-remove" onClick={() => remove(tag)} disabled={busy || disabled}
                aria-label={`Remove tag ${tag.name}`}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {prompt ? (
        <div className="tag-prompt" role="group" aria-label="Did you mean another tag?">
          <span>Did you mean <strong>{prompt.suggestion.name}</strong>?</span>
          <button type="button" className="button" onClick={() => answer(true)} disabled={busy}>
            Use “{prompt.suggestion.name}”
          </button>
          <button type="button" className="link-button" onClick={() => answer(false)} disabled={busy}>
            Create “{prompt.name}”
          </button>
          <button type="button" className="link-button" onClick={() => setPrompt(null)} disabled={busy}>Cancel</button>
        </div>
      ) : (
        <div className="tag-input-row">
          <div className="tag-combo">
            <label className="visually-hidden" htmlFor={`${id}-input`}>Add a tag</label>
            <input
              ref={input}
              id={`${id}-input`}
              className="text-input tag-input"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={Boolean(showList)}
              aria-controls={listId}
              aria-activedescendant={showList && active >= 0 ? optionId(active) : undefined}
              placeholder={tags.length ? '+ Tag' : '+ Add a tag'}
              autoComplete="off"
              maxLength={200}
              value={text}
              disabled={disabled}
              onChange={e => { setText(e.target.value); setOpen(true); setActive(-1) }}
              onFocus={() => setOpen(true)}
              onClick={() => setOpen(true)}
              onBlur={() => { setOpen(false); setActive(-1) }}
              onKeyDown={onKeyDown}
            />
            {showList && (
              <ul className="tag-options" id={listId} role="listbox" aria-label="Tags you've used">
                {matches.map((o, i) => (
                  <li
                    key={o.id}
                    id={optionId(i)}
                    role="option"
                    aria-selected={i === active}
                    className={`tag-option${i === active ? ' tag-option--active' : ''}`}
                    // mousedown, so the box keeps focus and the list doesn't close first
                    onMouseDown={e => { e.preventDefault(); pick(o) }}
                    onMouseEnter={() => setActive(i)}
                  >
                    <span>{o.name}</span>
                  </li>
                ))}
                {alreadyAdded && (
                  <li className="tag-option tag-option--note" role="presentation">
                    “{alreadyAdded.name}” is already on this album
                  </li>
                )}
              </ul>
            )}
          </div>
          {text.trim() && (
            <button type="button" className="button tag-add" onClick={() => submit()} disabled={busy || disabled}>Add</button>
          )}
        </div>
      )}
      {error && <p className="status status--error" role="alert">{error}</p>}
    </div>
  )
}

export default TagBox
