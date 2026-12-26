// The critics' scores from an album's Wikipedia ratings box
// ([{ publication, score_text, … }]), shared by the album page's Rating card
// and Critics tab and the server's "you vs critics" on the Reviews page.

// Aggregators summarise other critics, so they don't count as one.
export const AGGREGATORS = /metacritic|anydecentmusic|album of the year|aoty/i

// The critics' scores out of ten, averaged: only "x/y" scores, aggregators left out.
// { average, count } or null.
export function criticAverage(ratings) {
  const scores = []
  for (const r of ratings || []) {
    if (AGGREGATORS.test(r.publication || '')) continue
    const m = String(r.score_text || '').match(/^\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*$/)
    if (!m) continue
    const [value, outOf] = [Number(m[1]), Number(m[2])]
    if (outOf > 0 && value <= outOf) scores.push((value / outOf) * 10)
  }
  if (scores.length === 0) return null
  return { average: scores.reduce((a, b) => a + b, 0) / scores.length, count: scores.length }
}

// The aggregator scores (Metacritic first), for the Critics tab's lead tile.
export function aggregateScores(ratings) {
  return (ratings || []).filter(r => AGGREGATORS.test(r.publication || ''))
}
