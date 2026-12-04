const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')

function loadWorker() {
  const handlers = {}
  const showNotification = jest.fn()
  const openWindow = jest.fn()
  const self = {
    addEventListener: (type, listener) => { handlers[type] = listener },
    location: { origin: 'https://football.example' },
    registration: { showNotification },
    clients: { matchAll: async () => [], openWindow },
  }
  const fetch = jest.fn().mockResolvedValue({ status: 204 })
  const cache = { put: jest.fn(), keys: jest.fn().mockResolvedValue([]), delete: jest.fn(), match: jest.fn() }
  const caches = { open: async () => cache, match: jest.fn().mockResolvedValue('offline') }
  runInNewContext(readFileSync(require.resolve('../public/sw.js'), 'utf8'), { self, URL, fetch, caches })
  return { handlers, showNotification, openWindow, fetch, cache }
}

test('a delivered push shows a localized score and opens its match on click', async () => {
  const { handlers, showNotification, openWindow } = loadWorker()
  const notification = { title: 'Bàn thắng', body: 'Arsenal 1–0 Liverpool', matchId: 42, tag: '42:goal:1:0', subscriptionId: 'device-a' }
  const waitUntil = jest.fn()
  handlers.push({ waitUntil, data: { json: () => notification } })
  await waitUntil.mock.calls[0][0]
  const options = showNotification.mock.calls[0][1]
  expect(showNotification).toHaveBeenCalledWith('Bàn thắng', expect.objectContaining({ tag: notification.tag, body: notification.body }))
  handlers.notificationclick({ waitUntil, notification: { data: options.data, close: jest.fn() } })
  await waitUntil.mock.calls[1][0]
  expect(openWindow).toHaveBeenCalledWith('https://football.example/matches/42')
})

test('the worker leaves authenticated APIs and write requests to the network', () => {
  const { handlers } = loadWorker()
  const respondWith = jest.fn()
  for (const [method, pathname] of [['GET', '/api/dashboard'], ['GET', '/api/admin?view=users'], ['GET', '/api/platform-stats'], ['GET', '/api/predictions/season'], ['GET', '/api/auth/session'], ['GET', '/api/matches?status=IN_PLAY'], ['PUT', '/api/favorites/42']]) {
    handlers.fetch({ request: { method, url: 'https://football.example' + pathname }, respondWith })
  }
  expect(respondWith).not.toHaveBeenCalled()
})


test('HTML marked private or no-store and token URLs do not enter the offline cache', async () => {
  const { handlers, fetch, cache } = loadWorker()
  const respondWith = jest.fn()
  const navigate = async (path) => {
    handlers.fetch({ request: { method: 'GET', url: 'https://football.example' + path, mode: 'navigate' }, respondWith })
    return respondWith.mock.calls.at(-1)[0]
  }
  fetch.mockResolvedValueOnce(new Response('private', { headers: { 'Cache-Control': 'public, private, no-store' } }))
  await navigate('/matches/42')
  expect(cache.put).not.toHaveBeenCalled()
  expect(cache.delete).toHaveBeenCalledTimes(1)

  fetch.mockResolvedValueOnce(new Response('public', { headers: { 'Cache-Control': 'public, max-age=60' } }))
  await navigate('/matches/42?token=private')
  expect(cache.put).not.toHaveBeenCalled()

  fetch.mockRejectedValueOnce(new Error('offline'))
  await expect(navigate('/dashboard')).resolves.toBe('offline')
  fetch.mockRejectedValueOnce(new Error('offline'))
  await expect(navigate('/admin?view=users')).resolves.toBe('offline')
})

test('push is suppressed offline and after the active session changes', async () => {
  const { handlers, showNotification, fetch } = loadWorker()
  const waitUntil = jest.fn()
  const data = { json: () => ({ matchId: 42, subscriptionId: 'device-a' }) }
  fetch.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ status: 403 })
  for (const call of [0, 1]) {
    handlers.push({ waitUntil, data })
    await waitUntil.mock.calls[call][0]
  }
  expect(showNotification).not.toHaveBeenCalled()
})
