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
      // Knöpfe in der Benachrichtigung, z. B. „Nur 5 Karten“ (Android)
      actions: (data.actions || []).map((a) => ({ action: a.action, title: a.title })),
      data: {
        url: data.url || './',
        actions: Object.fromEntries((data.actions || []).map((a) => [a.action, a.url])),
      },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  // Knopf angetippt (event.action) → dessen Adresse, sonst die normale
  const target = (event.action && data.actions && data.actions[event.action]) || data.url || './';
  const url = new URL(target, self.registration.scope).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const w of windows) {
        if (w.url.startsWith(self.registration.scope)) {
          await w.focus();
          // Bei einem Knopf direkt dorthin springen (z. B. Mini-Runde)
          if (event.action && 'navigate' in w) await w.navigate(url);
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
