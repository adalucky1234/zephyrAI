// zephyrAI Service Worker v2: reliable Web Push + Cache-backed deep-link handoff for iOS PWAs.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let data = { title: "zephyrAI", body: "New hourly briefing available", url: "/index.html" };
  try { if (e.data) data = { ...data, ...e.data.json() }; } catch {}
  e.waitUntil(
    self.registration.showNotification(data.title || "zephyrAI", {
      body: data.body || "",
      icon: "/icon.svg",
      badge: "/icon.svg",
      tag: "zephyrai-briefing",
      renotify: true,
      data: { url: data.url || "/index.html" },
    })
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const target = new URL(e.notification.data?.url || "/index.html", self.location.origin).href;
  e.waitUntil((async () => {
    try {
      const c = await caches.open("zephyr-nav");
      await c.put("/__pending_nav", new Response(JSON.stringify({ url: target, ts: Date.now() }), {
        headers: { "content-type": "application/json" },
      }));
    } catch {}
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) {
      if (w.url.startsWith(self.location.origin)) {
        try { w.postMessage({ type: "open-url", url: target }); } catch {}
        if ("focus" in w) await w.focus();
        return;
      }
    }
    return self.clients.openWindow(target);
  })());
});
