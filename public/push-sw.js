// Wird in den Service Worker der App geladen (siehe vite.config.ts → importScripts).
// Empfängt die Lern-Erinnerung (Push) und öffnet beim Antippen die App.

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  const scope = self.registration.scope;
  event.waitUntil(
    self.registration.showNotification(data.title || 'Tango', {
      body: data.body || 'Zeit für Japanisch!',
      icon: scope + 'icon-192.png',
      badge: scope + 'badge-96.png',
      tag: 'tango-erinnerung', // neue Erinnerung ersetzt eine alte, statt sich zu stapeln
      renotify: true,
      data: { url: data.url || './' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || './', self.registration.scope).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const w of windows) {
        if (w.url.startsWith(self.registration.scope)) {
          await w.focus();
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
