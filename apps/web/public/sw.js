const cacheName = 'fa-pro-offline-v8'
const offlinePage = '/offline.html'
const offlineAssets = new Set([offlinePage, '/standalone.css', '/scroll-motion.js'])
const publicPage = /^\/(?:matches(?:\/(?:\d+|upcoming))?|teams(?:\/\d+(?:\/scouting)?)?|players(?:\/(?:\d+|compare))?|standings)?\/?$/
const publicApi = /^\/api\/(?:competitions\/[A-Z0-9]+\/(?:standings|teams|matches|seasons)|teams\/\d+(?:\/scouting|\/matches)?|persons(?:\/\d+(?:\/(?:career|form|heatmap|similar))?|\/compare)?|matches\/\d+(?:\/(?:shots|tactics|stats))?)$/

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll([...offlineAssets])).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter((key) => key.startsWith('fa-pro-offline-') && key !== cacheName)
      .map((key) => caches.delete(key)))
    await self.clients.claim()
  })())
})

function canCache(response, navigation) {
  const cacheControl = response.headers.get('Cache-Control') ?? ''
  const vary = response.headers.get('Vary') ?? ''
  const directive = (name) => new RegExp(`(?:^|,)\\s*${name}(?:\\s*[=,]|$)`, 'i').test(cacheControl)
  return response.ok && !response.redirected
    && !directive('private') && !directive('no-store')
    && !/(?:^|,)\s*(?:cookie|authorization|\*)(?:\s*,|\s*$)/i.test(vary)
    && (!navigation || directive('public'))
}

async function networkFirst(request, navigation) {
  const cache = await caches.open(cacheName)
  try {
    const response = await fetch(request)
    if (canCache(response, navigation)) {
      try {
        await cache.put(request, response.clone())
        const keys = (await cache.keys()).filter(({ url }) => !offlineAssets.has(new URL(url).pathname) && !url.includes('/_next/static/'))
        await Promise.all(keys.slice(0, Math.max(0, keys.length - 60)).map((key) => cache.delete(key)))
      } catch {
        // A full cache must not prevent online navigation.
      }
    } else {
      try { await cache.delete(request) } catch { /* Continue serving the network response. */ }
    }
    return response
  } catch {
    return (await cache.match(request)) ??
      (navigation ? await cache.match(offlinePage) : Response.error())
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return

  const hasSecret = [...url.searchParams.keys()].some((key) => /^(?:token|code|callbackUrl)$/i.test(key))
  if (hasSecret) {
    if (request.mode === 'navigate') {
      event.respondWith(fetch(request, { cache: 'no-store' }).catch(() => caches.match(offlinePage)))
    }
    return
  }

  if (request.mode === 'navigate') {
    // Only public HTML goes into shared browser storage.
    event.respondWith(publicPage.test(url.pathname)
      ? networkFirst(request, true)
      : fetch(request, { cache: 'no-store' }).catch(() => caches.match(offlinePage)))
  } else if (offlineAssets.has(url.pathname)) {
    event.respondWith(networkFirst(request, false))
  } else if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith((async () => {
      const cache = await caches.open(cacheName)
      const cached = await cache.match(request)
      if (cached) return cached
      const response = await fetch(request)
      if (canCache(response, false)) {
        try {
          await cache.put(request, response.clone())
        } catch {
          // The network response remains available.
        }
      }
      return response
    })())
  } else if (publicApi.test(url.pathname)) {
    event.respondWith(networkFirst(request, false))
  }
})

self.addEventListener('push', (event) => {
  if (!event.data) return
  event.waitUntil((async () => {
    const { title, body, matchId, tag, subscriptionId } = event.data.json()
    if (!Number.isInteger(matchId) || matchId <= 0 || typeof subscriptionId !== 'string') return
    const current = await fetch('/api/push/subscription', {
      headers: { 'x-push-subscription': subscriptionId }, credentials: 'same-origin', cache: 'no-store',
    }).catch(() => null)
    if (current?.status !== 204) return
    await self.registration.showNotification(title, {
      body, tag, icon: '/pwa-192.png', data: { path: `/matches/${matchId}`, subscriptionId },
    })
  })())
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const path = event.notification.data?.path
  if (!/^\/matches\/\d+$/.test(path)) return
  const url = new URL(path, self.location.origin).href
  event.waitUntil((async () => {
    const current = await fetch('/api/push/subscription', {
      headers: { 'x-push-subscription': event.notification.data?.subscriptionId ?? '' },
      credentials: 'same-origin', cache: 'no-store',
    }).catch(() => null)
    if (current?.status !== 204) return
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const existing = windows.find((window) => window.url === url)
    if (existing) return existing.focus()
    return self.clients.openWindow(url)
  })())
})

self.addEventListener('message', (event) => {
  if (event.data?.type === 'close-match-notifications') {
    event.waitUntil(self.registration.getNotifications().then((notifications) => {
      for (const notification of notifications) {
        if (/^\/matches\/\d+$/.test(notification.data?.path ?? '')) notification.close()
      }
    }))
  }
})
