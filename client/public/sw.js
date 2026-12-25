// Service worker for the installed app. It does one thing: when a page can't be
// loaded because there's no connection, it shows offline.html. Nothing else is
// cached or intercepted, so a new deploy shows up on the next load and no
// private data is stored on the phone.
//
// Changed offline.html? Bump the number so phones fetch the new copy.
const CACHE = 'offline-v1'
const OFFLINE_PAGE = '/offline.html'

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.add(new Request(OFFLINE_PAGE, { cache: 'reload' })))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(names => Promise.all(names.filter(name => name !== CACHE).map(name => caches.delete(name))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return
  event.respondWith(fetch(event.request).catch(() => caches.match(OFFLINE_PAGE)))
})
