// Tapping a phone notification opens (or focuses) the app on the right page.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const to = (event.notification.data && event.notification.data.to) || '/'
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const c of all) { if ('focus' in c) { await c.focus(); c.postMessage({ type: 'hobbay-open', to }); return } }
    await self.clients.openWindow(self.registration.scope + '#' + to)
  })())
})

// New versions wait for "Update now". The one exception: taking over from the older worker that updated by itself,
// whose open pages have no button to let this one in. The marker cache records that the hand-over has happened.
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    if (await caches.has('hobbay-update-v2')) return
    await caches.open('hobbay-update-v2')
    await self.skipWaiting()
  })())
})
