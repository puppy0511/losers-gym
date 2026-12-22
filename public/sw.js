// Zeigt Benachrichtigungen an und öffnet beim Antippen die passende Seite.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (e) => {
  let m = {};
  try { m = e.data.json(); } catch { /* leere Nachricht */ }
  e.waitUntil(self.registration.showNotification(m.title || "LOSERS GYM", {
    body: m.body || "", tag: m.tag, renotify: !!m.tag, icon: "/icon-192.png", data: { url: m.url || "/" },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "/", self.location.origin).href;
  e.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (open[0]) {
      try { await open[0].focus(); await open[0].navigate(url); return; } catch { /* dann neues Fenster */ }
    }
    await self.clients.openWindow(url);
  })());
});
