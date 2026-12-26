import { FACETS, NO_FILTERS, facetLabel } from './browse'
import Icon from '../icons'

// The filters that are on, each a button that takes it off.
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

export default ActiveChips
