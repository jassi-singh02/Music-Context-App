// The ink stamp that thumps onto a row after Add or Log (Zine look).
// Drawn in the page, not inside the row, so it survives the row re-rendering
// or remounting with its new state. Pure decoration: the row's own change
// says what happened, so the stamp is hidden from screen readers and skipped
// entirely under reduced motion or high contrast.
const QUIET = '(prefers-reduced-motion: reduce), (prefers-contrast: more), (forced-colors: active)'

// anchor: the element to stamp (an action row). align: where along it.
export function inkStamp(anchor, text, { align = 'start' } = {}) {
  if (!anchor?.isConnected || window.matchMedia?.(QUIET).matches) return
  const box = anchor.getBoundingClientRect()
  if (!box.width || !box.height) return
  const span = Math.min(box.width, 150) / 2
  const x = align === 'end' ? box.right - span : box.left + span
  const el = document.createElement('span')
  el.className = 'ink-stamp'
  el.setAttribute('aria-hidden', 'true')
  el.textContent = text
  el.style.left = `${x + window.scrollX}px`
  el.style.top = `${box.top + box.height / 2 + window.scrollY}px`
  el.addEventListener('animationend', () => el.remove(), { once: true })
  document.body.append(el)
  // If the animation never runs (tab hidden), don't leave the stamp behind.
  setTimeout(() => el.remove(), 2500)
}
