import { useEffect, useState } from 'react'

// Light / dark theme (design pass, Dec 2026). 'auto' follows the device;
// 'light' and 'dark' are your choice, remembered in this browser. The page
// always carries the theme in use as <html data-theme="light|dark">: the
// colours switch through color-scheme (light-dark() tokens), the rest
// (grain, blend) through [data-theme=dark]. index.html sets it before the
// first paint so there's no flash; this keeps it in step afterwards.

const KEY = 'theme'
export const THEMES = ['auto', 'light', 'dark']
const darkQuery = () => window.matchMedia('(prefers-color-scheme: dark)')

function stored() {
  try {
    const value = localStorage.getItem(KEY)
    return THEMES.includes(value) ? value : 'auto'
  } catch {
    return 'auto'
  }
}

function apply(pref) {
  const dark = pref === 'dark' || (pref === 'auto' && darkQuery().matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
}

// [pref, next()]: next() steps Auto → Light → Dark → Auto.
export function useTheme() {
  const [pref, setPref] = useState(stored)
  useEffect(() => {
    apply(pref)
    try {
      if (pref === 'auto') localStorage.removeItem(KEY)
      else localStorage.setItem(KEY, pref)
    } catch { /* private mode: the choice lasts for this visit */ }
    if (pref !== 'auto') return
    const query = darkQuery()
    const follow = () => apply('auto')
    query.addEventListener('change', follow)
    return () => query.removeEventListener('change', follow)
  }, [pref])
  const next = () => setPref(p => THEMES[(THEMES.indexOf(p) + 1) % THEMES.length])
  return [pref, next]
}
