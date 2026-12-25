import './pwa.css'

// What the installed (home screen) app needs beyond the page itself. The
// manifest and icons are linked in index.html; the offline page is public/sw.js.

// Colours the phone's status bar like the page behind it. Read from the page
// rather than written here, so it follows any palette or theme change.
function matchStatusBar() {
  let meta = document.querySelector('meta[name="theme-color"]')
  if (!meta) {
    meta = document.createElement('meta')
    meta.name = 'theme-color'
    document.head.append(meta)
  }
  meta.content = getComputedStyle(document.body).backgroundColor
}

export function setUpPwa() {
  matchStatusBar()
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', matchStatusBar)
  new MutationObserver(matchStatusBar)
    .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })

  // Builds only, so it never sits between you and the dev server.
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js')
      .catch(error => console.warn('Offline page unavailable:', error.message))
  }
}
