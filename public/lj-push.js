self.addEventListener('push', (event) => {
  const data = event.data.json()
  if (!['calendar', 'movies', 'shows', 'todo'].includes(data.tab)) return
  event.waitUntil(self.registration.showNotification(data.heading, {
    body: data.body,
    icon: new URL('icons/icon-192.png', self.registration.scope).href,
    tag: data.tab + '-' + data.id,
    data: {
      id: data.id,
      tab: data.tab,
      day: data.day,
      recipient: data.recipient,
    },
  }))
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil((async () => {
    const route = event.notification.data
    const windows = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    })
    const app = windows.find((c) =>
      c.url.startsWith(self.registration.scope) &&
      c.frameType === 'top-level' && c.url.includes('#lj-app')
    )
    if (app) {
      await app.focus()
      app.postMessage({ ljRoute: route })
      return
    }
    const url = new URL(self.registration.scope)
    url.hash = 'lj-open=' + encodeURIComponent(JSON.stringify(route))
    await self.clients.openWindow(url.href)
  })())
})
