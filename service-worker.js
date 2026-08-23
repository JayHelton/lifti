const CACHE_VERSION = "v27";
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
      await maybeNotifyFromStore().catch(() => {});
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
  event.waitUntil(Promise.all([openApp(view), maybeNotifyFromStore().catch(() => {})]));
});

self.addEventListener("notificationclose", (event) => {
  if (event.notification?.data?.scheduled || String(event.notification?.tag || "").includes("fasting")) {
    event.waitUntil(maybeNotifyFromStore().catch(() => {}));
  }
});

const DB_NAME = "liftiDB";
const DB_VERSION = 3;

// A bare indexedDB.open() CREATES the database at version 1 with no object
// stores when it is missing. The worker wakes for fasting pings while the app is
// closed, so that stub would be what the app finds on next launch: it upgrades
// the empty stub, sees no data, and re-seeds the default program over the user's
// own. The worker must therefore never create or upgrade the database — it only
// attaches to one the app already built.
async function openLiftiDB() {
  if (typeof indexedDB.databases === "function") {
    const databases = await indexedDB.databases().catch(() => null);
    if (Array.isArray(databases) && !databases.some((entry) => entry?.name === DB_NAME)) {
      return null;
    }
  }
  return new Promise((resolve) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      // Either the database is missing or the app has not upgraded it yet.
      // Aborting the versionchange transaction discards a database created by
      // this request, so the worker leaves no stub behind.
      request.transaction?.abort();
    };
    request.onsuccess = () => resolve(request.result);
    request.onblocked = () => resolve(null);
    // Never reject: these run inside background events with no UI to report to,
    // and there is nothing worth doing beyond skipping the notification.
    request.onerror = () => resolve(null);
  });
}

async function getSetting(key) {
  const db = await openLiftiDB();
  if (!db) return null;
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
  if (!db) return;
  try {
    if (!db.objectStoreNames.contains("settings")) return;
    await new Promise((resolve, reject) => {
      const tx = db.transaction("settings", "readwrite");
      tx.objectStore("settings").put({ key, value });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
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
  const isNextBlock = Number.isFinite(ends) && atMs >= ends;
  const kind = isNextBlock ? snapshot.nextKind : snapshot.kind;
  const hours = isNextBlock ? snapshot.nextHours : snapshot.hours;
  const next = isNextBlock ? snapshot.kind : snapshot.nextKind;
  return {
    event,
    kind: kind === "eating" ? "eating" : "fasting",
    status: statusFromKind(kind),
    next: statusFromKind(next),
    hours: hours ? `${hours}h` : "—",
    elapsed: formatElapsed(isNextBlock ? Math.max(0, atMs - ends) : elapsed),
    remaining: formatElapsed(isNextBlock
      ? Math.max(0, (Number(hours) || 0) * 60 * 60 * 1000 - Math.max(0, atMs - ends))
      : remaining),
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
  const shown = await notifyFromSnapshot(snapshot);
  if (!shown && snapshot) await scheduleTriggeredNotifications(snapshot);
}

function isScheduledFastingTag(tag) {
  return tag === FASTING_SCHEDULED_TAG || String(tag || "").startsWith(`${FASTING_SCHEDULED_TAG}-`);
}

async function getTriggeredNotifications() {
  try {
    return await self.registration.getNotifications({ includeTriggered: true });
  } catch {
    return self.registration.getNotifications();
  }
}

async function clearScheduledFastingNotifications() {
  const notifications = await getTriggeredNotifications();
  notifications
    .filter((notification) => notification.data?.scheduled || isScheduledFastingTag(notification.tag))
    .forEach((notification) => notification.close());
}

function listUpcomingFastingEvents(snapshot, nowMs = Date.now(), limit = 30) {
  if (!snapshot?.enabled || !snapshot.startedAt) return [];
  const startedMs = new Date(snapshot.startedAt).getTime();
  const endsMs = snapshotEndsMs(snapshot);
  const intervalMs = Math.max(5, Math.round((Number(snapshot.intervalMinutes) || 10) / 5) * 5) * 60 * 1000;
  const leadMs = Math.max(5, Number(snapshot.leadMinutes) || 10) * 60 * 1000;
  nowMs = new Date(nowMs).getTime();
  if (!Number.isFinite(startedMs) || !Number.isFinite(endsMs) || !Number.isFinite(nowMs)) return [];

  const reminders = [];
  const lastReminderMs = new Date(snapshot.lastRemindedAt || snapshot.startedAt).getTime();
  let reminderAt = (Number.isFinite(lastReminderMs) ? lastReminderMs : startedMs) + intervalMs;
  while (reminderAt <= nowMs && reminderAt < endsMs) reminderAt += intervalMs;
  while (reminderAt < endsMs) {
    reminders.push({ kind: "Reminder", at: reminderAt });
    reminderAt += intervalMs;
  }

  const nextHours = Number(snapshot.nextHours) || 0;
  if (nextHours > 0) {
    const nextEnd = endsMs + nextHours * 60 * 60 * 1000;
    let nextReminder = endsMs + intervalMs;
    while (nextReminder < nextEnd) {
      reminders.push({ kind: "Reminder", at: nextReminder });
      nextReminder += intervalMs;
    }
  }

  const anchors = [];
  const warnAt = endsMs - leadMs;
  if (warnAt > nowMs && snapshot.lastWarnedBlockId !== snapshot.blockId) {
    anchors.push({ kind: "Almost done", at: warnAt });
  }
  if (endsMs > nowMs) {
    anchors.push({ kind: "Starting", at: endsMs });
  }

  const reminderSlots = Math.max(0, limit - anchors.length);
  return [...reminders.filter((event) => event.at > nowMs).slice(0, reminderSlots), ...anchors]
    .sort((a, b) => a.at - b.at)
    .slice(0, limit);
}

async function scheduleTriggeredNotifications(snapshot) {
  await clearScheduledFastingNotifications();
  if (!snapshot?.enabled || typeof TimestampTrigger === "undefined") return;

  for (const event of listUpcomingFastingEvents(snapshot)) {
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
  const shown = await notifyFromSnapshot(snapshot);
  if (!shown) await scheduleTriggeredNotifications(snapshot);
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
