// "Find a filter": matches what you type against every filter value in the
// Collection (styles, labels, artists, tags…). Plain functions with no React
// and no display text, so the server's tests can cover them.
//
// An option is { value, text, count, also? }: text is what you see, count is
// how many albums picking it would show (0 when other filters rule it out),
// and also lists other spellings to match ("UK" for United Kingdom).

// The words in a text, for matching: lower case, no accents, no punctuation.
export function searchWords(text) {
  return String(text ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC')
    .toLowerCase()
    .split(/[^\p{L}\p{N}\p{M}]+/u)
    .filter(Boolean)
}

// How well one text matches, lower is better, null for no match:
// 0 the whole text, 1 its start, 2 the start of a later word, 3 inside a word.
// Spaces and hyphens don't count, so "lo fi" and "lofi" both find "lo-fi".
function rankText(query, text) {
  const words = searchWords(text)
  const joined = words.join('')
  if (joined === query) return 0
  if (joined.startsWith(query)) return 1
  if (words.some((_, i) => i > 0 && words.slice(i).join('').startsWith(query))) return 2
  return joined.includes(query) ? 3 : null
}

function rankOption(query, option) {
  const ranks = [option.text, ...(option.also ?? [])].map(t => rankText(query, t)).filter(r => r !== null)
  return ranks.length ? Math.min(...ranks) : null
}

// The options matching a query, best first: ones you can pick before empty
// ones, then the closest match, then most albums, then A–Z.
export function matchOptions(query, options) {
  const wanted = searchWords(query).join('')
  if (!wanted) return []
  return options
    .map(option => ({ option, rank: rankOption(wanted, option) }))
    .filter(m => m.rank !== null)
    .sort((a, b) => (a.option.count === 0) - (b.option.count === 0)
      || a.rank - b.rank || b.option.count - a.option.count || a.option.text.localeCompare(b.option.text))
}

// The same across several filters. groups: [{ key, label, options }] in page
// order. Returns the groups with a match as { key, label, options, more },
// the group with the best match first; more is how many were left out.
export function searchFilters(query, groups, { perGroup = 5 } = {}) {
  return groups
    .map((group, order) => ({ group, order, matches: matchOptions(query, group.options) }))
    .filter(g => g.matches.length)
    .sort((a, b) => (a.matches[0].option.count === 0) - (b.matches[0].option.count === 0)
      || a.matches[0].rank - b.matches[0].rank || a.order - b.order)
    .map(({ group, matches }) => ({
      key: group.key,
      label: group.label,
      options: matches.slice(0, perGroup).map(m => m.option),
      more: Math.max(0, matches.length - perGroup),
    }))
}
