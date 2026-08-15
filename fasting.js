export const MIN_NOTIFY_INTERVAL_MINUTES = 10;

export const DEFAULT_NOTIFY_MESSAGE = "{status} for {elapsed}. Weight {weight}.";

export const DEFAULT_FASTING_PREFERENCES = {
  notifyEnabled: false,
  notifyIntervalMinutes: MIN_NOTIFY_INTERVAL_MINUTES,
  notifyMessage: DEFAULT_NOTIFY_MESSAGE,
  eatingNote: "",
  fastingNote: "",
  lastNotifiedAt: ""
};

export const NOTIFY_TOKENS = ["status", "elapsed", "weight", "note", "kind"];

export function isBlockKind(value) {
  return value === "eating" || value === "fasting";
}

export function statusLabel(kind) {
  return kind === "eating" ? "Eating" : "Not eating";
}

export function normalizeIntervalMinutes(value, fallback = MIN_NOTIFY_INTERVAL_MINUTES) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(MIN_NOTIFY_INTERVAL_MINUTES, Math.round(parsed));
}

export function normalizePreferences(raw = {}) {
  return {
    notifyEnabled: Boolean(raw.notifyEnabled),
    notifyIntervalMinutes: normalizeIntervalMinutes(raw.notifyIntervalMinutes),
    notifyMessage: String(raw.notifyMessage ?? DEFAULT_NOTIFY_MESSAGE),
    eatingNote: String(raw.eatingNote ?? ""),
    fastingNote: String(raw.fastingNote ?? ""),
    lastNotifiedAt: String(raw.lastNotifiedAt ?? "")
  };
}

export function formatElapsed(ms) {
  const totalSeconds = Math.max(0, Math.floor(Number(ms) / 1000) || 0);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours) return `${hours}h ${String(minutes).padStart(2, "0")}m`;
  if (minutes) return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  return `${seconds}s`;
}

export function formatElapsedClock(ms) {
  const totalSeconds = Math.max(0, Math.floor(Number(ms) / 1000) || 0);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function latestRegisteredWeight(entries = []) {
  if (!Array.isArray(entries) || !entries.length) return null;
  const sorted = [...entries].sort((a, b) => {
    const aTime = new Date(a.createdAt || a.date || 0).getTime();
    const bTime = new Date(b.createdAt || b.date || 0).getTime();
    if (bTime !== aTime) return bTime - aTime;
    return String(b.date || "").localeCompare(String(a.date || ""));
  });
  const latest = sorted[0];
  const weight = Number(latest?.weight);
  if (!Number.isFinite(weight) || weight <= 0) return null;
  return {
    weight,
    date: latest.date || "",
    createdAt: latest.createdAt || ""
  };
}

export function formatWeightLabel(weightInfo, unit = "lb") {
  if (!weightInfo || !Number.isFinite(Number(weightInfo.weight))) return "—";
  return `${Number(weightInfo.weight).toFixed(1)} ${unit || "lb"}`;
}

export function interpolateMessage(template, context = {}) {
  return String(template ?? "").replaceAll(/\{(status|elapsed|weight|note|kind)\}/g, (_, key) => {
    const value = context[key];
    if (value == null || value === "") return "—";
    return String(value);
  });
}

export function elapsedMs(startedAt, now = Date.now()) {
  const start = new Date(startedAt).getTime();
  const current = new Date(now).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(current)) return 0;
  return Math.max(0, current - start);
}

export function buildNotifyContext({ kind, note, startedAt, now = Date.now(), weightLabel } = {}) {
  return {
    kind: kind === "eating" ? "eating" : "fasting",
    status: statusLabel(kind),
    elapsed: formatElapsed(elapsedMs(startedAt, now)),
    weight: weightLabel || "—",
    note: String(note || "").trim() || "—"
  };
}

export function isNotificationDue(lastNotifiedAt, intervalMinutes, now = Date.now(), startedAt = null) {
  const intervalMs = normalizeIntervalMinutes(intervalMinutes) * 60 * 1000;
  const nowMs = new Date(now).getTime();
  if (!Number.isFinite(nowMs)) return false;
  const anchor = lastNotifiedAt || startedAt;
  if (!anchor) return false;
  const anchorMs = new Date(anchor).getTime();
  if (!Number.isFinite(anchorMs)) return false;
  return nowMs - anchorMs >= intervalMs;
}

export function createBlock({ id, kind, note, startedAt } = {}) {
  return {
    id: id || `fast-${Date.now().toString(36)}`,
    kind: isBlockKind(kind) ? kind : "fasting",
    note: String(note ?? ""),
    startedAt: startedAt || new Date().toISOString(),
    endedAt: null
  };
}

export function closeBlock(block, endedAt = new Date().toISOString()) {
  if (!block) return null;
  return {
    ...block,
    endedAt: block.endedAt || endedAt
  };
}

export function blockDurationSeconds(block, now = Date.now()) {
  if (!block?.startedAt) return 0;
  const start = new Date(block.startedAt).getTime();
  const end = block.endedAt ? new Date(block.endedAt).getTime() : new Date(now).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
  return Math.max(0, Math.round((end - start) / 1000));
}

export function activeBlock(blocks = []) {
  if (!Array.isArray(blocks)) return null;
  return blocks.find((block) => block && !block.endedAt) || null;
}

export function draftNoteForKind(preferences, kind) {
  const prefs = normalizePreferences(preferences);
  return kind === "eating" ? prefs.eatingNote : prefs.fastingNote;
}

export function buildNotificationPayload({ preferences, block, weightLabel, now = Date.now() } = {}) {
  const prefs = normalizePreferences(preferences);
  const context = buildNotifyContext({
    kind: block?.kind,
    note: block?.note,
    startedAt: block?.startedAt,
    now,
    weightLabel
  });
  return {
    title: "Lifti",
    body: interpolateMessage(prefs.notifyMessage, context),
    tag: "lifti-fasting-status"
  };
}

export function buildNotifySnapshot({ preferences, block, weightLabel } = {}) {
  const prefs = normalizePreferences(preferences);
  return {
    enabled: Boolean(prefs.notifyEnabled && block && !block.endedAt),
    intervalMinutes: prefs.notifyIntervalMinutes,
    messageTemplate: prefs.notifyMessage,
    weightLabel: weightLabel || "—",
    kind: block?.kind || "fasting",
    note: block?.note || "",
    startedAt: block?.startedAt || "",
    lastNotifiedAt: prefs.lastNotifiedAt || ""
  };
}
