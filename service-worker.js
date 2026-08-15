const CACHE_VERSION = "v15";
const CACHE_NAME = `lifti-${CACHE_VERSION}`;
const FASTING_NOTIFY_TAG = "lifti-fasting-status";
const FASTING_SCHEDULED_TAG = "lifti-fasting-scheduled";

const PRECACHE_URLS = [
  "./",
  "index.html",
  "style.css",
  "app.js",
  "db.js",
  "ui.js",
  "programs.js",
  "completions.js",
  "program-io.js",
  "bodyweight.js",
  "fasting.js",
  "manifest.webmanifest",
  "favicon.svg",
  "fonts/press-start-2p-latin.woff2",
  "fonts/jersey-10-latin.woff2",
  "icons/mascot.svg",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await Promise.all(
        PRECACHE_URLS.map((url) =>
          cache.add(new Request(url, { cache: "reload" })).catch(() => {})
        )
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }
  if (event.data?.type === "SYNC_FASTING_NOTIFY") {
    event.waitUntil(syncFastingNotifications(event.data.snapshot));
  }
  if (event.data?.type === "SHOW_FASTING_NOTIFICATION") {
    event.waitUntil(showFastingNotification(event.data.payload));
  }
});

self.addEventListener("periodicsync", (event) => {
  if (event.tag === "fasting-status") {
    event.waitUntil(maybeNotifyFromStore());
  }
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const view = event.notification.data?.view || "fasting";
  event.waitUntil(openApp(view));
});

function openLiftiDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("liftiDB");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function getSetting(key) {
  const db = await openLiftiDB();
  try {
    if (!db.objectStoreNames.contains("settings")) return null;
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("settings", "readonly");
      const request = tx.objectStore("settings").get(key);
      request.onsuccess = () => resolve(request.result ? request.result.value : null);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

async function putSetting(key, value) {
  const db = await openLiftiDB();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction("settings", "readwrite");
      tx.objectStore("settings").put({ key, value });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

function interpolateMessage(template, context) {
  return String(template || "").replace(/\{(status|elapsed|weight|note|kind)\}/g, (_, key) => {
    const value = context[key];
    return value == null || value === "" ? "—" : String(value);
  });
}

function formatElapsed(ms) {
  const totalSeconds = Math.max(0, Math.floor(Number(ms) / 1000) || 0);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours) return `${hours}h ${String(minutes).padStart(2, "0")}m`;
  if (minutes) return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  return `${seconds}s`;
}

function notifyContext(snapshot, atMs) {
  const started = new Date(snapshot.startedAt).getTime();
  const elapsed = Number.isFinite(started) ? Math.max(0, atMs - started) : 0;
  return {
    kind: snapshot.kind === "eating" ? "eating" : "fasting",
    status: snapshot.kind === "eating" ? "Eating" : "Not eating",
    elapsed: formatElapsed(elapsed),
    weight: snapshot.weightLabel || "—",
    note: String(snapshot.note || "").trim() || "—"
  };
}

function isFastingNotifyDue(snapshot, nowMs) {
  if (!snapshot?.enabled || !snapshot.startedAt) return false;
  const intervalMs = Math.max(10, Number(snapshot.intervalMinutes) || 10) * 60 * 1000;
  const anchor = snapshot.lastNotifiedAt || snapshot.startedAt;
  const anchorMs = new Date(anchor).getTime();
  if (!Number.isFinite(anchorMs)) return false;
  return nowMs - anchorMs >= intervalMs;
}

async function showFastingNotification(payload) {
  if (!payload) return;
  await self.registration.showNotification(payload.title || "Lifti", {
    body: payload.body || "",
    tag: payload.tag || FASTING_NOTIFY_TAG,
    renotify: true,
    icon: "icons/icon-192.png",
    badge: "icons/icon-192.png",
    data: { view: "fasting" }
  });
}

async function notifyFromSnapshot(snapshot, nowMs = Date.now()) {
  if (!isFastingNotifyDue(snapshot, nowMs)) return false;
  await showFastingNotification({
    title: "Lifti",
    body: interpolateMessage(snapshot.messageTemplate, notifyContext(snapshot, nowMs)),
    tag: FASTING_NOTIFY_TAG
  });
  const lastNotifiedAt = new Date(nowMs).toISOString();
  const nextSnapshot = { ...snapshot, lastNotifiedAt };
  await putSetting("fastingNotifySnapshot", nextSnapshot);
  const prefs = await getSetting("fasting");
  if (prefs && typeof prefs === "object") {
    await putSetting("fasting", { ...prefs, lastNotifiedAt });
  }
  await scheduleTriggeredNotifications(nextSnapshot);
  return true;
}

async function maybeNotifyFromStore() {
  const snapshot = await getSetting("fastingNotifySnapshot");
  await notifyFromSnapshot(snapshot);
}

async function clearScheduledFastingNotifications() {
  const notifications = await self.registration.getNotifications({
    tag: FASTING_SCHEDULED_TAG
  });
  notifications.forEach((notification) => notification.close());
}

async function scheduleTriggeredNotifications(snapshot) {
  await clearScheduledFastingNotifications();
  if (!snapshot?.enabled || typeof TimestampTrigger === "undefined") return;

  const intervalMs = Math.max(10, Number(snapshot.intervalMinutes) || 10) * 60 * 1000;
  const startedMs = new Date(snapshot.startedAt).getTime();
  const lastMs = new Date(snapshot.lastNotifiedAt || snapshot.startedAt).getTime();
  if (!Number.isFinite(startedMs) || !Number.isFinite(lastMs)) return;

  const count = 12;
  for (let index = 1; index <= count; index += 1) {
    const when = lastMs + intervalMs * index;
    if (when <= Date.now()) continue;
    await self.registration.showNotification("Lifti", {
      body: interpolateMessage(snapshot.messageTemplate, notifyContext(snapshot, when)),
      tag: FASTING_SCHEDULED_TAG,
      icon: "icons/icon-192.png",
      badge: "icons/icon-192.png",
      data: { view: "fasting" },
      showTrigger: new TimestampTrigger(when)
    }).catch(() => {});
  }
}

async function syncFastingNotifications(snapshot) {
  if (!snapshot?.enabled) {
    await clearScheduledFastingNotifications();
    return;
  }
  await notifyFromSnapshot(snapshot);
  await scheduleTriggeredNotifications(snapshot);
}

async function openApp(view) {
  const target = new URL(`#${view}`, self.registration.scope).href;
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const client of windows) {
    if ("focus" in client) {
      await client.focus();
      client.postMessage({ type: "OPEN_VIEW", view });
      return;
    }
  }
  await self.clients.openWindow(target);
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;

  if (request.mode === "navigate") {
    event.waitUntil(maybeNotifyFromStore().catch(() => {}));
    event.respondWith(
      (async () => {
        try {
          const network = await fetch(request);
          const cache = await caches.open(CACHE_NAME);
          cache.put(request, network.clone()).catch(() => {});
          return network;
        } catch (error) {
          const cache = await caches.open(CACHE_NAME);
          return (
            (await cache.match(request)) ||
            (await cache.match("index.html")) ||
            (await cache.match("./")) ||
            Response.error()
          );
        }
      })()
    );
    return;
  }

  if (!sameOrigin) return;

  const isAppShell =
    request.destination === "script" ||
    request.destination === "style" ||
    request.destination === "manifest" ||
    url.pathname.endsWith(".html");

  if (isAppShell) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        try {
          const network = await fetch(new Request(request, { cache: "reload" }));
          if (network && network.ok) cache.put(request, network.clone()).catch(() => {});
          return network;
        } catch (error) {
          return (await cache.match(request)) || Response.error();
        }
      })()
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) return cached;
      try {
        const network = await fetch(request);
        if (network && network.ok) cache.put(request, network.clone()).catch(() => {});
        return network;
      } catch (error) {
        return cached || Response.error();
      }
    })()
  );
});
