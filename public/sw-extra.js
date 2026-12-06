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
