const CACHE_VERSION = "v23";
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
  return String(template || "").replace(/\{(event|status|elapsed|remaining|next|hours|weight|note|kind)\}/g, (_, key) => {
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

function statusFromKind(kind) {
  return kind === "eating" ? "Eating" : "Fasting";
}

function snapshotEndsMs(snapshot) {
  const started = new Date(snapshot.startedAt).getTime();
  const hours = Number(snapshot.hours);
  if (Number.isFinite(started) && hours > 0) {
    return started + hours * 60 * 60 * 1000;
  }
  return new Date(snapshot.endsAt || 0).getTime();
}

function notifyContext(snapshot, atMs, event) {
  const started = new Date(snapshot.startedAt).getTime();
  const ends = snapshotEndsMs(snapshot);
  const elapsed = Number.isFinite(started) ? Math.max(0, atMs - started) : 0;
  const remaining = Number.isFinite(ends) ? Math.max(0, ends - atMs) : 0;
  const isNextStart = event === "Starting" && Number.isFinite(ends) && atMs >= ends;
  const kind = isNextStart ? snapshot.nextKind : snapshot.kind;
  const hours = isNextStart ? snapshot.nextHours : snapshot.hours;
  const next = isNextStart ? snapshot.kind : snapshot.nextKind;
  return {
    event,
    kind: kind === "eating" ? "eating" : "fasting",
    status: statusFromKind(kind),
    next: statusFromKind(next),
    hours: hours ? `${hours}h` : "—",
    elapsed: formatElapsed(isNextStart ? 0 : elapsed),
    remaining: formatElapsed(isNextStart ? (Number(hours) || 0) * 60 * 60 * 1000 : remaining),
    weight: snapshot.weightLabel || "—"
  };
}

function dueFastingEvents(snapshot, nowMs) {
  if (!snapshot?.enabled || !snapshot.startedAt) return [];
  const startedMs = new Date(snapshot.startedAt).getTime();
  const endsMs = snapshotEndsMs(snapshot);
  const leadMs = Math.max(5, Number(snapshot.leadMinutes) || 10) * 60 * 1000;
  const intervalMs = Math.max(5, Math.round((Number(snapshot.intervalMinutes) || 10) / 5) * 5) * 60 * 1000;
  const events = [];
  if (snapshot.lastStartedBlockId !== snapshot.blockId && nowMs >= startedMs) {
    events.push("started");
  }
  const reminderAnchor = snapshot.lastRemindedAt || snapshot.startedAt;
  const reminderMs = new Date(reminderAnchor).getTime();
  if (Number.isFinite(reminderMs) && nowMs - reminderMs >= intervalMs && (!Number.isFinite(endsMs) || nowMs < endsMs)) {
    events.push("reminder");
  }
  if (Number.isFinite(endsMs) && snapshot.lastWarnedBlockId !== snapshot.blockId && nowMs >= endsMs - leadMs && nowMs < endsMs) {
    events.push("ending");
  }
  if (Number.isFinite(endsMs) && nowMs >= endsMs && snapshot.lastWarnedBlockId !== `${snapshot.blockId}:next`) {
    events.push("next-start");
  }
  return events;
}

function fastingAlertOptions(payload = {}, extras = {}) {
  const kindTag = extras.test ? "lifti-fasting-test" : (payload.tag || FASTING_NOTIFY_TAG);
  const firedAt = Number(extras.timestamp) || Date.now();
  const options = {
    body: payload.body || "",
    tag: `${kindTag}-${firedAt}`,
    renotify: true,
    silent: false,
    requireInteraction: true,
    vibrate: [240, 120, 240, 120, 360],
    icon: "icons/icon-192.png",
    badge: "icons/icon-192.png",
    image: "icons/icon-512.png",
    timestamp: firedAt,
    data: { view: "fasting", kindTag },
    actions: [{ action: "open", title: "Open Lifti" }]
  };
  if (Number.isFinite(Number(extras.triggerAt)) && typeof TimestampTrigger !== "undefined") {
    options.showTrigger = new TimestampTrigger(Number(extras.triggerAt));
    options.tag = `${kindTag}-${extras.triggerAt}`;
    options.timestamp = Number(extras.triggerAt);
  }
  return options;
}

async function dismissPriorFastingAlerts(kindTag) {
  if (!kindTag) return;
  const existing = await self.registration.getNotifications();
  existing
    .filter((notification) => {
      if (notification.showTrigger) return false;
      const tag = String(notification.tag || "");
      const dataTag = notification.data?.kindTag;
      return dataTag === kindTag || tag === kindTag || tag.startsWith(`${kindTag}-`);
    })
    .forEach((notification) => notification.close());
}

async function showFastingNotification(payload) {
  if (!payload) return;
  const kindTag = payload.tag || FASTING_NOTIFY_TAG;
  await dismissPriorFastingAlerts(kindTag);
  await self.registration.showNotification(payload.title || "Lifti", fastingAlertOptions(payload));
}

async function notifyFromSnapshot(snapshot, nowMs = Date.now()) {
  const events = dueFastingEvents(snapshot, nowMs);
  if (!events.length) return false;

  const nextSnapshot = { ...snapshot };
  const prefs = await getSetting("fasting");
  const nextPrefs = prefs && typeof prefs === "object" ? { ...prefs } : null;

  for (const event of events) {
    const label = event === "ending" ? "Almost done" : event === "reminder" ? "Reminder" : "Starting";
    await showFastingNotification({
      title: "Lifti",
      body: interpolateMessage(snapshot.messageTemplate, notifyContext(snapshot, nowMs, label)),
      tag: event === "ending"
        ? `${FASTING_NOTIFY_TAG}-ending`
        : event === "reminder"
          ? `${FASTING_NOTIFY_TAG}-reminder`
          : `${FASTING_NOTIFY_TAG}-start`
    });
    if (event === "started") {
      nextSnapshot.lastStartedBlockId = snapshot.blockId;
      if (nextPrefs) nextPrefs.lastStartedBlockId = snapshot.blockId;
    }
    if (event === "ending") {
      nextSnapshot.lastWarnedBlockId = snapshot.blockId;
      if (nextPrefs) nextPrefs.lastWarnedBlockId = snapshot.blockId;
    }
    if (event === "reminder") {
      const remindedAt = new Date(nowMs).toISOString();
      nextSnapshot.lastRemindedAt = remindedAt;
      if (nextPrefs) nextPrefs.lastRemindedAt = remindedAt;
    }
    if (event === "next-start") {
      nextSnapshot.lastWarnedBlockId = `${snapshot.blockId}:next`;
      if (nextPrefs) nextPrefs.lastWarnedBlockId = `${snapshot.blockId}:next`;
    }
  }

  await putSetting("fastingNotifySnapshot", nextSnapshot);
  if (nextPrefs) await putSetting("fasting", nextPrefs);
  await scheduleTriggeredNotifications(nextSnapshot);
  return true;
}

async function maybeNotifyFromStore() {
  const snapshot = await getSetting("fastingNotifySnapshot");
  await notifyFromSnapshot(snapshot);
}

function isScheduledFastingTag(tag) {
  return tag === FASTING_SCHEDULED_TAG || String(tag || "").startsWith(`${FASTING_SCHEDULED_TAG}-`);
}

async function clearScheduledFastingNotifications() {
  const notifications = await self.registration.getNotifications();
  notifications
    .filter((notification) => isScheduledFastingTag(notification.tag))
    .forEach((notification) => notification.close());
}

async function scheduleTriggeredNotifications(snapshot) {
  await clearScheduledFastingNotifications();
  if (!snapshot?.enabled || typeof TimestampTrigger === "undefined") return;

  const endsMs = snapshotEndsMs(snapshot);
  const startedMs = new Date(snapshot.startedAt).getTime();
  const leadMs = Math.max(5, Number(snapshot.leadMinutes) || 10) * 60 * 1000;
  const intervalMs = Math.max(5, Math.round((Number(snapshot.intervalMinutes) || 10) / 5) * 5) * 60 * 1000;
  if (!Number.isFinite(endsMs) || !Number.isFinite(startedMs)) return;

  const now = Date.now();
  const upcoming = [];
  const lastReminderMs = new Date(snapshot.lastRemindedAt || snapshot.startedAt).getTime();
  let reminderAt = (Number.isFinite(lastReminderMs) ? lastReminderMs : startedMs) + intervalMs;
  while (reminderAt <= now && reminderAt < endsMs) reminderAt += intervalMs;
  if (reminderAt > now && reminderAt < endsMs) {
    upcoming.push({ kind: "Reminder", at: reminderAt });
  }

  const warnAt = endsMs - leadMs;
  if (warnAt > now && snapshot.lastWarnedBlockId !== snapshot.blockId) {
    upcoming.push({ kind: "Almost done", at: warnAt });
  }
  if (endsMs > now) {
    upcoming.push({ kind: "Starting", at: endsMs });
  }

  upcoming.sort((a, b) => a.at - b.at);
  for (const event of upcoming.slice(0, 3)) {
    const slug = event.kind === "Reminder" ? "reminder" : event.kind === "Almost done" ? "ending" : "start";
    await self.registration.showNotification("Lifti", fastingAlertOptions({
      body: interpolateMessage(snapshot.messageTemplate, notifyContext(snapshot, event.at, event.kind)),
      tag: `${FASTING_SCHEDULED_TAG}-${slug}`
    }, { triggerAt: event.at })).catch(() => {});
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
