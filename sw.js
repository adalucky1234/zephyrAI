// zephyrAI Service Worker: receives native Web Push notifications and opens the exact briefing on click.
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
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (wins) => {
      for (const w of wins) {
        if (w.url.startsWith(self.location.origin)) {
          try { w.postMessage({ type: "open-url", url: target }); } catch {}
          if ("focus" in w) await w.focus();
          return;
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
