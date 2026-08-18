const DB_NAME = "liftiDB";
const DB_VERSION = 3;
export const STORES = ["templates", "sessions", "exerciseLibrary", "bodyweight", "runs", "settings", "completions", "fastingBlocks"];

let dbPromise;
let activeDB;
let persistPromise;

function promisifyRequest(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// Without this the origin is "best-effort" storage: Chrome evicts it under disk
// pressure and WebKit drops it after ~7 days of no visits, which takes the whole
// IndexedDB database — programs included — with it.
export function requestPersistentStorage() {
  if (persistPromise) return persistPromise;
  persistPromise = (async () => {
    const storage = globalThis.navigator?.storage;
    if (!storage?.persist || !storage?.persisted) return "unsupported";
    try {
      if (await storage.persisted()) return "persisted";
      return (await storage.persist()) ? "persisted" : "best-effort";
    } catch {
      return "unsupported";
    }
  })();
  return persistPromise;
}

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("templates")) {
        const store = db.createObjectStore("templates", { keyPath: "id" });
        store.createIndex("day", "day", { unique: true });
      }
      if (!db.objectStoreNames.contains("sessions")) {
        const store = db.createObjectStore("sessions", { keyPath: "id" });
        store.createIndex("status", "status");
        store.createIndex("startedAt", "startedAt");
      }
      if (!db.objectStoreNames.contains("exerciseLibrary")) {
        db.createObjectStore("exerciseLibrary", { keyPath: "name" });
      }
      if (!db.objectStoreNames.contains("bodyweight")) {
        const store = db.createObjectStore("bodyweight", { keyPath: "id" });
        store.createIndex("date", "date");
      }
      if (!db.objectStoreNames.contains("runs")) {
        const store = db.createObjectStore("runs", { keyPath: "id" });
        store.createIndex("startTime", "startTime");
      }
      if (!db.objectStoreNames.contains("settings")) {
        db.createObjectStore("settings", { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains("completions")) {
        const store = db.createObjectStore("completions", { keyPath: "id" });
        store.createIndex("completedAt", "completedAt");
        store.createIndex("programDayId", "programDayId");
        store.createIndex("exerciseId", "exerciseId");
      }
      if (!db.objectStoreNames.contains("fastingBlocks")) {
        const store = db.createObjectStore("fastingBlocks", { keyPath: "id" });
        store.createIndex("startedAt", "startedAt");
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      // Drop the cached handle when the connection dies so the next call
      // reopens instead of throwing InvalidStateError forever.
      const forget = () => {
        if (activeDB !== db) return;
        activeDB = undefined;
        dbPromise = undefined;
      };
      db.onversionchange = () => {
        db.close();
        forget();
      };
      db.onclose = forget;
      activeDB = db;
      resolve(db);
    };
    request.onblocked = () => {
      // Another tab is holding an older version open; it will close eventually.
      console.warn("Lifti: IndexedDB upgrade blocked by another open tab.");
    };
    request.onerror = () => {
      dbPromise = undefined;
      reject(request.error);
    };
  });
  return dbPromise;
}

export async function getAll(storeName) {
  const db = await openDB();
  const tx = db.transaction(storeName, "readonly");
  return promisifyRequest(tx.objectStore(storeName).getAll());
}

export async function get(storeName, key) {
  const db = await openDB();
  const tx = db.transaction(storeName, "readonly");
  return promisifyRequest(tx.objectStore(storeName).get(key));
}

export async function put(storeName, value) {
  const db = await openDB();
  const tx = db.transaction(storeName, "readwrite");
  const request = tx.objectStore(storeName).put(value);
  await Promise.all([promisifyRequest(request), txDone(tx)]);
  return value;
}

export async function bulkPut(storeName, values) {
  const db = await openDB();
  const tx = db.transaction(storeName, "readwrite");
  const store = tx.objectStore(storeName);
  values.forEach((value) => store.put(value));
  await txDone(tx);
  return values;
}

export async function remove(storeName, key) {
  const db = await openDB();
  const tx = db.transaction(storeName, "readwrite");
  tx.objectStore(storeName).delete(key);
  await txDone(tx);
}

export async function clearStore(storeName) {
  const db = await openDB();
  const tx = db.transaction(storeName, "readwrite");
  tx.objectStore(storeName).clear();
  await txDone(tx);
}

export async function count(storeName) {
  const db = await openDB();
  const tx = db.transaction(storeName, "readonly");
  return promisifyRequest(tx.objectStore(storeName).count());
}

// Clear + repopulate in a single transaction. Two transactions would leave the
// store empty if the writes abort (a duplicate `day` trips the unique index),
// which is how an imported program could vanish mid-swap.
export async function replaceStore(storeName, values) {
  const db = await openDB();
  const tx = db.transaction(storeName, "readwrite");
  const store = tx.objectStore(storeName);
  store.clear();
  values.forEach((value) => store.put(value));
  await txDone(tx);
  return values;
}

export async function getSetting(key, fallback = null) {
  const record = await get("settings", key);
  return record ? record.value : fallback;
}

export async function setSetting(key, value) {
  return put("settings", { key, value });
}

// The `seeded` flag alone is not proof of a fresh install: it lives in the same
// store it guards, so anything that recreates the database (storage eviction, a
// service worker creating a store-less stub, a wiped settings store) makes an
// existing user look brand new and the defaults overwrite their program. Treat
// real data as the source of truth and only seed a genuinely empty database.
export function shouldSeedDefaults({ seeded, templateCount, hasPreferences } = {}) {
  if (seeded) return false;
  if (Number(templateCount) > 0) return false;
  if (hasPreferences) return false;
  return true;
}

export async function seedDefaultsIfNeeded(defaults) {
  const [seeded, templateCount, preferences] = await Promise.all([
    getSetting("seeded", false),
    count("templates"),
    getSetting("preferences", null)
  ]);

  if (!shouldSeedDefaults({ seeded, templateCount, hasPreferences: Boolean(preferences) })) {
    // Data survived but the marker did not — restore the marker, never the data.
    if (!seeded) await setSetting("seeded", true);
    return false;
  }

  await bulkPut("templates", defaults.templates);
  await bulkPut("exerciseLibrary", defaults.exerciseLibrary);
  await bulkPut("settings", defaults.settings);
  await setSetting("seeded", true);
  return true;
}

export async function exportAllData() {
  const data = {
    app: "Lifti",
    db: DB_NAME,
    version: DB_VERSION,
    exportedAt: new Date().toISOString(),
    stores: {}
  };
  for (const store of STORES) {
    data.stores[store] = await getAll(store);
  }
  return data;
}

export async function importAllData(data) {
  if (!data || !data.stores) throw new Error("Backup file is missing store data.");
  const db = await openDB();
  const tx = db.transaction(STORES, "readwrite");
  for (const storeName of STORES) {
    const store = tx.objectStore(storeName);
    store.clear();
    const records = Array.isArray(data.stores[storeName]) ? data.stores[storeName] : [];
    records.forEach((record) => store.put(record));
  }
  await txDone(tx);
}
