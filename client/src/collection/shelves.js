// The Collection's shelves. The rules (what's on each shelf, in what order)
// live in shared/shelf-rules.mjs, so the server builds the same shelves for
// Spotify playlists. This file adds what only the page needs: a saved
// shelf's subtitle and its See all link.
import { savedShelfRules } from '../../../shared/shelf-rules.mjs'
import { describeFilters } from './browse'

export {
  TOP_SHELF_MAX, LEDGE_MAX, SPINES_MAX, RECENT_DAYS, STALE_MIN_PLAYS, STALE_MONTHS,
  PARTIAL_MIN_PLAYS, PARTIAL_MAX_SHARE, STYLE_SHELVES,
  topShelf, queueShelf, rated, reviewed, recentlyAdded, notInAWhile, heardPart,
  topStyles, allShelves, shelfById, buildShelves,
} from '../../../shared/shelf-rules.mjs'

// A saved shelf ({ id, name, filters, sort }) as a shelf row. See all opens
// Browse all with its rules, sort and id, where changes can update it.
export function savedShelf(saved, tagNames) {
  const rules = describeFilters(saved.filters, tagNames)
  return {
    ...savedShelfRules(saved),
    subtitle: rules === saved.name ? 'Your shelf' : `Your shelf · ${rules}`,
    browseQuery: { ...saved.filters, sort: saved.sort, sortChosen: true, saved: saved.id },
  }
}
