// zephyrbrief Service Worker v4: writes pending deep-link on BOTH push and notificationclick to beat iOS PWA wake race.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

async function savePendingNav(url) {
  try {
    const c = await caches.open("zephyr-nav");
    await c.put("/__pending_nav", new Response(JSON.stringify({ url, ts: Date.now() }), {
      headers: { "content-type": "application/json" },
    }));
  } catch {}
}

self.addEventListener("push", (e) => {
  let data = { title: "zephyrbrief", body: "New hourly briefing available", url: "/index.html" };
  try { if (e.data) data = { ...data, ...e.data.json() }; } catch {}
  const target = new URL(data.url || "/index.html", self.location.origin).href;
  e.waitUntil((async () => {
    await savePendingNav(target);
    await self.registration.showNotification(data.title || "zephyrbrief", {
      body: data.body || "",
      icon: "/logo.jpg",
      badge: "/icon.svg",
      tag: "zephyrai-briefing",
      silent: true,
      data: { url: target },
    });
  })());
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const target = new URL(e.notification.data?.url || "/index.html", self.location.origin).href;
  e.waitUntil((async () => {
    await savePendingNav(target);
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
