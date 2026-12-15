const offlineCache = 'inventory-offline-v1'
const offlinePage = '/offline.html'

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(offlineCache)
    await cache.add(new Request(offlinePage, { cache: 'reload' }))
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('inventory-offline-') && key !== offlineCache) {
        await caches.delete(key)
      }
    }
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || event.request.mode !== 'navigate' ||
      url.origin !== self.location.origin || /^\/api(?:\/|$)/.test(url.pathname)) {
    return
  }
  event.respondWith((async () => {
    try {
      const response = await fetch(event.request)
      if (![502, 503, 504].includes(response.status)) {
        return response
      }
    } catch {
      // The device or server is unreachable.
    }
    return await caches.match(offlinePage) ?? Response.error()
  })())
})
