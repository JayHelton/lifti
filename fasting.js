export const MIN_BLOCK_HOURS = 1;
export const MAX_BLOCK_HOURS = 48;
export const DEFAULT_FASTING_HOURS = 12;
export const DEFAULT_EATING_HOURS = 8;
export const MIN_NOTIFY_LEAD_MINUTES = 10;
export const MIN_NOTIFY_INTERVAL_MINUTES = 5;
export const DEFAULT_NOTIFY_INTERVAL_MINUTES = 10;

export const DEFAULT_NOTIFY_MESSAGE = "{event}: {status} · {remaining} left · next {next}. Weight {weight}.";

export const DEFAULT_FASTING_PREFERENCES = {
  fastingHours: DEFAULT_FASTING_HOURS,
  eatingHours: DEFAULT_EATING_HOURS,
  notifyEnabled: false,
  notifyLeadMinutes: MIN_NOTIFY_LEAD_MINUTES,
  notifyIntervalMinutes: DEFAULT_NOTIFY_INTERVAL_MINUTES,
  notifyMessage: DEFAULT_NOTIFY_MESSAGE,
  lastWarnedBlockId: "",
  lastStartedBlockId: "",
  lastRemindedAt: ""
};

export const NOTIFY_TOKENS = ["event", "status", "elapsed", "remaining", "next", "hours", "weight", "kind"];

export const CYCLE_PRESETS = [
  { fasting: 12, eating: 8, label: "12/8" },
  { fasting: 16, eating: 8, label: "16/8" },
  { fasting: 18, eating: 6, label: "18/6" },
  { fasting: 20, eating: 4, label: "20/4" },
  { fasting: 14, eating: 10, label: "14/10" }
];

export function isBlockKind(value) {
  return value === "eating" || value === "fasting";
}

export function statusLabel(kind) {
  return kind === "eating" ? "Eating" : "Fasting";
}

export function nextKind(kind) {
  return kind === "eating" ? "fasting" : "eating";
}

export function normalizeHours(value, fallback = DEFAULT_FASTING_HOURS) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(MAX_BLOCK_HOURS, Math.max(MIN_BLOCK_HOURS, Math.round(parsed)));
}

export function normalizeLeadMinutes(value, fallback = MIN_NOTIFY_LEAD_MINUTES) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(MIN_NOTIFY_LEAD_MINUTES, Math.round(parsed));
}

export function normalizeIntervalMinutes(value, fallback = DEFAULT_NOTIFY_INTERVAL_MINUTES) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(MIN_NOTIFY_INTERVAL_MINUTES, Math.round(parsed / 5) * 5);
}

export function normalizePreferences(raw = {}) {
  const leadFallback = raw.notifyLeadMinutes == null && raw.notifyIntervalMinutes != null
    ? raw.notifyIntervalMinutes
    : MIN_NOTIFY_LEAD_MINUTES;
  return {
    fastingHours: normalizeHours(raw.fastingHours, DEFAULT_FASTING_HOURS),
    eatingHours: normalizeHours(raw.eatingHours, DEFAULT_EATING_HOURS),
    notifyEnabled: Boolean(raw.notifyEnabled),
    notifyLeadMinutes: normalizeLeadMinutes(raw.notifyLeadMinutes ?? leadFallback),
    notifyIntervalMinutes: normalizeIntervalMinutes(raw.notifyIntervalMinutes),
    notifyMessage: String(raw.notifyMessage ?? DEFAULT_NOTIFY_MESSAGE),
    lastWarnedBlockId: String(raw.lastWarnedBlockId ?? ""),
    lastStartedBlockId: String(raw.lastStartedBlockId ?? ""),
    lastRemindedAt: String(raw.lastRemindedAt ?? "")
  };
}

export function hoursForKind(preferences, kind) {
  const prefs = normalizePreferences(preferences);
  return kind === "eating" ? prefs.eatingHours : prefs.fastingHours;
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
  return String(template ?? "").replaceAll(/\{(event|status|elapsed|remaining|next|hours|weight|note|kind)\}/g, (_, key) => {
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

export function plannedMs(block, preferences) {
  const hours = Number(block?.hours) > 0
    ? normalizeHours(block.hours, hoursForKind(preferences, block?.kind))
    : hoursForKind(preferences, block?.kind);
  return hours * 60 * 60 * 1000;
}

export function remainingMs(block, now = Date.now(), preferences) {
  if (!block?.startedAt) return 0;
  return Math.max(0, plannedMs(block, preferences) - elapsedMs(block.startedAt, now));
}

export function blockEndsAt(block, preferences) {
  if (!block?.startedAt) return "";
  const start = new Date(block.startedAt).getTime();
  if (!Number.isFinite(start)) return "";
  return new Date(start + plannedMs(block, preferences)).toISOString();
}

export function isBlockComplete(block, now = Date.now(), preferences) {
  return Boolean(block?.startedAt) && remainingMs(block, now, preferences) <= 0;
}

export function isAlmostDone(block, now = Date.now(), preferences) {
  const prefs = normalizePreferences(preferences);
  const leadMs = prefs.notifyLeadMinutes * 60 * 1000;
  const remaining = remainingMs(block, now, prefs);
  return remaining > 0 && remaining <= leadMs;
}

export function buildNotifyContext({
  kind,
  hours,
  startedAt,
  now = Date.now(),
  weightLabel,
  event = "Almost done",
  preferences
} = {}) {
  const prefs = normalizePreferences(preferences);
  const block = { kind, hours: hours || hoursForKind(prefs, kind), startedAt };
  const next = nextKind(kind);
  return {
    event,
    kind: kind === "eating" ? "eating" : "fasting",
    status: statusLabel(kind),
    next: statusLabel(next),
    hours: `${block.hours}h`,
    elapsed: formatElapsed(elapsedMs(startedAt, now)),
    remaining: formatElapsed(remainingMs(block, now, prefs)),
    weight: weightLabel || "—"
  };
}

export function toDatetimeLocalValue(iso, now = new Date()) {
  const date = iso ? new Date(iso) : new Date(now);
  if (!Number.isFinite(date.getTime())) return toDatetimeLocalValue(null, now);
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function parseDatetimeLocalValue(value, fallback = new Date().toISOString()) {
  if (!value) return fallback;
  const raw = String(value).trim();
  if (/[zZ]$/.test(raw) || /[+-]\d{2}:\d{2}$/.test(raw)) {
    const absolute = new Date(raw);
    if (Number.isFinite(absolute.getTime())) return absolute.toISOString();
    return fallback;
  }
  const match = raw.match(
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?$/
  );
  if (match) {
    const date = new Date(
      Number(match[1]),
      Number(match[2]) - 1,
      Number(match[3]),
      Number(match[4]),
      Number(match[5]),
      Number(match[6] || 0),
      0
    );
    if (Number.isFinite(date.getTime())) return date.toISOString();
  }
  const parsed = new Date(raw);
  if (Number.isFinite(parsed.getTime())) return parsed.toISOString();
  return fallback;
}

export function clampStartedAt(iso, now = Date.now()) {
  const time = new Date(iso).getTime();
  const current = new Date(now).getTime();
  if (!Number.isFinite(time)) return new Date(current).toISOString();
  if (!Number.isFinite(current) || time > current) return new Date(current).toISOString();
  return new Date(time).toISOString();
}

export function applyStartedAt(block, startedAt, now = Date.now()) {
  if (!block) return null;
  return {
    ...block,
    startedAt: clampStartedAt(startedAt, now)
  };
}

export function createBlock({ id, kind, hours, startedAt, preferences } = {}) {
  const safeKind = isBlockKind(kind) ? kind : "fasting";
  return {
    id: id || `fast-${Date.now().toString(36)}`,
    kind: safeKind,
    hours: hours || hoursForKind(preferences, safeKind),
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

export function normalizeFastingBlock(block, now = Date.now()) {
  if (!block) return null;
  const startedAt = parseDatetimeLocalValue(block.startedAt, block.startedAt);
  return {
    ...block,
    kind: isBlockKind(block.kind) ? block.kind : "fasting",
    hours: normalizeHours(block.hours, hoursForKind({}, block.kind)),
    startedAt: Number.isFinite(new Date(startedAt).getTime())
      ? clampStartedAt(startedAt, now)
      : clampStartedAt(new Date(now).toISOString(), now),
    endedAt: block.endedAt || null
  };
}

export function activeBlock(blocks = []) {
  if (!Array.isArray(blocks)) return null;
  return blocks.find((block) => block && !block.endedAt) || null;
}

export function recoverActiveFast({
  blocks = [],
  backup = null,
  draft = "",
  preferences,
  now = Date.now(),
  id
} = {}) {
  const normalized = (Array.isArray(blocks) ? blocks : [])
    .map((block) => normalizeFastingBlock(block, now))
    .filter(Boolean);
  const current = activeBlock(normalized);
  if (current) return { blocks: normalized, active: current, created: false };

  if (backup && !backup.endedAt) {
    const restored = normalizeFastingBlock(backup, now);
    if (restored && !restored.endedAt) {
      const exists = normalized.some((block) => block.id === restored.id);
      return {
        blocks: exists ? normalized.map((block) => (block.id === restored.id ? restored : block)) : [...normalized, restored],
        active: restored,
        created: !exists
      };
    }
  }

  if (draft) {
    const startedAt = parseDatetimeLocalValue(draft, "");
    if (startedAt) {
      const created = applyStartedAt(createBlock({
        id,
        kind: "fasting",
        hours: hoursForKind(preferences, "fasting"),
        startedAt,
        preferences
      }), startedAt, now);
      return { blocks: [...normalized, created], active: created, created: true };
    }
  }

  return { blocks: normalized, active: null, created: false };
}

export function resolveCycle(blocks = [], preferences, now = Date.now(), idFactory) {
  const prefs = normalizePreferences(preferences);
  const nextBlocks = Array.isArray(blocks) ? blocks.map((block) => ({ ...block })) : [];
  const events = [];
  let makeId = typeof idFactory === "function" ? idFactory : null;
  let serial = 0;

  for (let guard = 0; guard < 48; guard += 1) {
    const current = activeBlock(nextBlocks);
    if (!current || !isBlockComplete(current, now, prefs)) break;

    const endedAt = blockEndsAt(current, prefs) || new Date(now).toISOString();
    const closed = closeBlock(current, endedAt);
    const index = nextBlocks.findIndex((block) => block.id === current.id);
    if (index >= 0) nextBlocks[index] = closed;
    events.push({ type: "ended", block: closed });

    const kind = nextKind(closed.kind);
    serial += 1;
    const started = createBlock({
      id: makeId ? makeId() : `fast-cycle-${serial}`,
      kind,
      hours: hoursForKind(prefs, kind),
      startedAt: endedAt,
      preferences: prefs
    });
    nextBlocks.push(started);
    events.push({ type: "started", block: started });
  }

  return { blocks: nextBlocks, events };
}

export function isReminderDue(lastRemindedAt, intervalMinutes, now = Date.now(), startedAt = null) {
  const intervalMs = normalizeIntervalMinutes(intervalMinutes) * 60 * 1000;
  const nowMs = new Date(now).getTime();
  const anchor = lastRemindedAt || startedAt;
  if (!anchor || !Number.isFinite(nowMs)) return false;
  const anchorMs = new Date(anchor).getTime();
  if (!Number.isFinite(anchorMs)) return false;
  return nowMs - anchorMs >= intervalMs;
}

export function notifyEventLabel(event) {
  if (event === "started") return "Starting";
  if (event === "ending") return "Almost done";
  if (event === "reminder") return "Reminder";
  return "Starting";
}

export function pendingNotifyEvents(block, preferences, now = Date.now()) {
  const prefs = normalizePreferences(preferences);
  if (!block || block.endedAt) return [];
  const events = [];
  if (prefs.lastStartedBlockId !== block.id) events.push("started");
  if (isReminderDue(prefs.lastRemindedAt, prefs.notifyIntervalMinutes, now, block.startedAt)) {
    events.push("reminder");
  }
  if (isAlmostDone(block, now, prefs) && prefs.lastWarnedBlockId !== block.id) {
    events.push("ending");
  }
  return events;
}

export function resolveFastingPreviewBlock({
  blocks = [],
  startedAtDraft = "",
  preferences,
  now = Date.now()
} = {}) {
  const current = activeBlock(blocks);
  if (current) return { block: current, idle: false };
  if (startedAtDraft) {
    return {
      block: {
        kind: "fasting",
        hours: hoursForKind(preferences, "fasting"),
        startedAt: parseDatetimeLocalValue(startedAtDraft, new Date(now).toISOString())
      },
      idle: false
    };
  }
  return {
    block: {
      kind: "fasting",
      hours: hoursForKind(preferences, "fasting"),
      startedAt: new Date(now).toISOString()
    },
    idle: true
  };
}

export function previewNotifyEvent(block, preferences, now = Date.now(), { idle = false } = {}) {
  if (idle || !block?.startedAt) return "Starting";
  if (isAlmostDone(block, now, preferences)) return "Almost done";
  return "Reminder";
}

export function buildPreviewNotificationPayload({
  preferences,
  blocks = [],
  startedAtDraft = "",
  block,
  idle,
  weightLabel,
  now = Date.now()
} = {}) {
  const resolved = block
    ? { block, idle: Boolean(idle) }
    : resolveFastingPreviewBlock({ blocks, startedAtDraft, preferences, now });
  return buildNotificationPayload({
    preferences,
    block: resolved.block,
    weightLabel,
    now,
    event: previewNotifyEvent(resolved.block, preferences, now, { idle: resolved.idle })
  });
}

export function buildNotificationPayload({
  preferences,
  block,
  weightLabel,
  now = Date.now(),
  event = "Almost done"
} = {}) {
  const prefs = normalizePreferences(preferences);
  const context = buildNotifyContext({
    kind: block?.kind,
    hours: block?.hours,
    startedAt: block?.startedAt,
    now,
    weightLabel,
    event,
    preferences: prefs
  });
  return {
    title: "Lifti",
    body: interpolateMessage(prefs.notifyMessage, context),
    tag: event === "Starting"
      ? "lifti-fasting-start"
      : event === "Reminder"
        ? "lifti-fasting-reminder"
        : "lifti-fasting-ending"
  };
}

export const MAX_SCHEDULED_FASTING_EVENTS = 30;

export function fastingNotificationOptions(payload = {}, extras = {}) {
  const kindTag = extras.test ? "lifti-fasting-test" : (payload.tag || "lifti-fasting-status");
  const triggerAt = Number(extras.triggerAt);
  const firedAt = Number.isFinite(triggerAt) ? triggerAt : (Number(extras.timestamp) || Date.now());
  return {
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
    data: { view: "fasting", kindTag, scheduled: Number.isFinite(triggerAt) },
    actions: [{ action: "open", title: "Open Lifti" }]
  };
}

export function snapshotEndMs(snapshot) {
  const started = new Date(snapshot?.startedAt).getTime();
  const hours = Number(snapshot?.hours);
  if (Number.isFinite(started) && hours > 0) return started + hours * 60 * 60 * 1000;
  return new Date(snapshot?.endsAt || 0).getTime();
}

export function buildSnapshotNotifyContext(snapshot, atMs, event = "Reminder") {
  const ends = snapshotEndMs(snapshot);
  const isNext = Number.isFinite(ends) && atMs >= ends;
  const kind = isNext ? snapshot.nextKind : snapshot.kind;
  const hours = isNext ? snapshot.nextHours : snapshot.hours;
  const currentIsEating = snapshot.kind === "eating";
  return buildNotifyContext({
    kind,
    hours,
    startedAt: isNext && Number.isFinite(ends) ? new Date(ends).toISOString() : snapshot.startedAt,
    now: atMs,
    weightLabel: snapshot.weightLabel,
    event,
    preferences: {
      notifyLeadMinutes: snapshot.leadMinutes,
      fastingHours: currentIsEating ? snapshot.nextHours : snapshot.hours,
      eatingHours: currentIsEating ? snapshot.hours : snapshot.nextHours
    }
  });
}

export function listUpcomingFastingEvents(snapshot, nowMs = Date.now(), limit = MAX_SCHEDULED_FASTING_EVENTS) {
  if (!snapshot?.enabled || !snapshot.startedAt) return [];
  const startedMs = new Date(snapshot.startedAt).getTime();
  const endsMs = snapshotEndMs(snapshot);
  const intervalMs = Math.max(5, Math.round((Number(snapshot.intervalMinutes) || 10) / 5) * 5) * 60 * 1000;
  const leadMs = Math.max(5, Number(snapshot.leadMinutes) || 10) * 60 * 1000;
  nowMs = new Date(nowMs).getTime();
  if (!Number.isFinite(startedMs) || !Number.isFinite(endsMs) || !Number.isFinite(nowMs)) return [];

  const reminders = [];
  const lastReminderMs = new Date(snapshot.lastRemindedAt || snapshot.startedAt).getTime();
  let reminderAt = (Number.isFinite(lastReminderMs) ? lastReminderMs : startedMs) + intervalMs;
  while (reminderAt <= nowMs && reminderAt < endsMs) reminderAt += intervalMs;
  while (reminderAt < endsMs) {
    reminders.push({ kind: "Reminder", at: reminderAt, phase: "current" });
    reminderAt += intervalMs;
  }

  const nextHours = Number(snapshot.nextHours) || 0;
  if (nextHours > 0) {
    const nextEnd = endsMs + nextHours * 60 * 60 * 1000;
    let nextReminder = endsMs + intervalMs;
    while (nextReminder < nextEnd) {
      reminders.push({ kind: "Reminder", at: nextReminder, phase: "next" });
      nextReminder += intervalMs;
    }
  }

  const anchors = [];
  const warnAt = endsMs - leadMs;
  if (warnAt > nowMs && snapshot.lastWarnedBlockId !== snapshot.blockId) {
    anchors.push({ kind: "Almost done", at: warnAt, phase: "current" });
  }
  if (endsMs > nowMs) {
    anchors.push({ kind: "Starting", at: endsMs, phase: "next" });
  }

  const reminderSlots = Math.max(0, limit - anchors.length);
  return [...reminders.filter((event) => event.at > nowMs).slice(0, reminderSlots), ...anchors]
    .sort((a, b) => a.at - b.at)
    .slice(0, limit);
}

export function buildNotifySnapshot({ preferences, block, weightLabel } = {}) {
  const prefs = normalizePreferences(preferences);
  const current = block && !block.endedAt ? block : null;
  const kind = current?.kind || "fasting";
  const next = nextKind(kind);
  return {
    enabled: Boolean(prefs.notifyEnabled && current),
    blockId: current?.id || "",
    intervalMinutes: prefs.notifyIntervalMinutes,
    leadMinutes: prefs.notifyLeadMinutes,
    lastRemindedAt: prefs.lastRemindedAt || "",
    messageTemplate: prefs.notifyMessage,
    weightLabel: weightLabel || "—",
    kind,
    hours: current?.hours || hoursForKind(prefs, kind),
    nextKind: next,
    nextHours: hoursForKind(prefs, next),
    startedAt: current?.startedAt || "",
    endsAt: current ? blockEndsAt(current, prefs) : "",
    lastWarnedBlockId: prefs.lastWarnedBlockId || "",
    lastStartedBlockId: prefs.lastStartedBlockId || ""
  };
}
