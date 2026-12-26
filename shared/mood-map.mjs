// The mood map's geometry (slice M3): nine areas, one per Energy and Feel
// word, and where each album's cover goes. Up is louder, right is brighter.
// Plain numbers in and out, so the server's tests can cover it.
import { ENERGY_BANDS, FEEL_BANDS, energyOf, feelOf } from './shelf-rules.mjs'

// Every area, loudest row first, darkest first within it (reading order).
export const AREAS = [...ENERGY_BANDS].reverse().flatMap(([energy]) => FEEL_BANDS.map(([feel]) => ({ key: `${energy}-${feel}`, energy, feel })))

export function areaOf(album) {
  const energy = energyOf(album)
  const feel = feelOf(album)
  return energy && feel ? `${energy}-${feel}` : null
}

const band = (bands, word) => bands.find(([key]) => key === word)

// An area's box on a map of this size. zoom: an area's key, when that area
// fills the whole map (the others have no box then).
export function areaBox(area, { width, height, zoom = null }) {
  if (zoom) return zoom === area.key ? { left: 0, top: 0, width, height } : null
  const [, eFrom, eTo] = band(ENERGY_BANDS, area.energy)
  const [, fFrom, fTo] = band(FEEL_BANDS, area.feel)
  return {
    left: (fFrom / 100) * width, top: (1 - eTo / 100) * height,
    width: ((fTo - fFrom) / 100) * width, height: ((eTo - eFrom) / 100) * height,
  }
}

const LABEL = 26 // px at an area's top kept clear for its name
const EDGE = 4 // px between a cover and its area's edge
const GAP = 2 // px between covers
const FILL = 0.7 // how much of the fullest area its covers may take
const ROUNDS = 2500 // enough for a full area to settle; most need a few dozen

const clamp = (v, low, high) => Math.min(Math.max(v, low), Math.max(low, high))

// Moves covers apart until none overlap, keeping each inside the box. spots:
// [{ x, y }] centres, changed in place. False if they never settled.
function spread(spots, step, box) {
  for (let round = 0; round < ROUNDS; round++) {
    let moved = false
    for (let i = 0; i < spots.length; i++) {
      for (let j = i + 1; j < spots.length; j++) {
        const a = spots[i]
        const b = spots[j]
        const dx = b.x - a.x
        const dy = b.y - a.y
        const overX = step - Math.abs(dx)
        const overY = step - Math.abs(dy)
        if (overX <= 0.01 || overY <= 0.01) continue
        moved = true
        // Along the shorter way out, then for a few rounds the longer, so
        // covers pressed against an edge can slip past each other.
        const alongX = (round >> 3) % 3 === 2 ? overX > overY : overX <= overY
        const push = (alongX ? overX : overY) / 2 + 0.05
        const sign = (alongX ? dx : dy) || (i % 2 ? 1 : -1)
        const by = sign > 0 ? push : -push
        if (alongX) { a.x -= by; b.x += by } else { a.y -= by; b.y += by }
      }
    }
    for (const s of spots) {
      s.x = clamp(s.x, box.minX, box.maxX)
      s.y = clamp(s.y, box.minY, box.maxY)
    }
    if (!moved) return true
  }
  return false
}

// For an area too full to settle: rows and columns, each cover taking the
// free place nearest its own. Overlaps only if there aren't enough places.
function lineUp(spots, step, box) {
  const across = Math.max(1, Math.floor((box.maxX - box.minX) / step) + 1)
  const down = Math.max(1, Math.floor((box.maxY - box.minY) / step) + 1, Math.ceil(spots.length / across))
  const at = (i, n, from, to) => (n === 1 ? (from + to) / 2 : from + (i / (n - 1)) * (to - from))
  const places = Array.from({ length: across * down }, (_, i) => ({
    x: at(i % across, across, box.minX, box.maxX), y: at(Math.floor(i / across), down, box.minY, box.maxY),
  }))
  const pairs = spots.flatMap((s, i) => places.map((p, j) => [i, j, (s.x - p.x) ** 2 + (s.y - p.y) ** 2])).sort((a, b) => a[2] - b[2])
  const placed = new Set()
  const taken = new Set()
  for (const [i, j] of pairs) {
    if (placed.has(i) || taken.has(j)) continue
    placed.add(i)
    taken.add(j)
    Object.assign(spots[i], places[j])
  }
}

// Where every scored album goes: { size, places: [{ album, area, x, y }] },
// x and y a cover's centre in px. Covers start at their album's exact score
// and are nudged apart within their own area, so a cover never sits under the
// wrong word. All covers are one size, set by the fullest area.
export function placeCovers(albums, { width, height, zoom = null, maxSize = 44, minSize = 18 }) {
  const byArea = new Map(AREAS.map(area => [area.key, []]))
  for (const album of albums) byArea.get(areaOf(album))?.push(album)
  const shown = AREAS.map(area => ({ area, box: areaBox(area, { width, height, zoom }), list: byArea.get(area.key) })).filter(a => a.box && a.list.length)

  const fits = ({ box, list }) => Math.sqrt(((box.width - 2 * EDGE) * (box.height - LABEL - EDGE) * FILL) / list.length) - GAP
  const size = Math.floor(clamp(Math.min(maxSize, ...shown.map(fits)), minSize, maxSize))

  const places = []
  for (const { area, box, list } of shown) {
    const [, eFrom, eTo] = band(ENERGY_BANDS, area.energy)
    const [, fFrom, fTo] = band(FEEL_BANDS, area.feel)
    const inner = {
      minX: box.left + EDGE + size / 2, maxX: box.left + box.width - EDGE - size / 2,
      minY: box.top + LABEL + size / 2, maxY: box.top + box.height - EDGE - size / 2,
    }
    const spots = list.map(album => ({
      album,
      area: area.key,
      x: clamp(box.left + ((album.mood.valence - fFrom) / (fTo - fFrom)) * box.width, inner.minX, inner.maxX),
      y: clamp(box.top + (1 - (album.mood.energy - eFrom) / (eTo - eFrom)) * box.height, inner.minY, inner.maxY),
    }))
    const starts = spots.map(({ x, y }) => ({ x, y }))
    if (!spread(spots, size + GAP, inner)) {
      spots.forEach((s, i) => Object.assign(s, starts[i]))
      lineUp(spots, size + GAP, inner)
    }
    places.push(...spots)
  }
  return { size, places }
}
