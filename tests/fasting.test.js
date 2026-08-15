import assert from "node:assert/strict";
import test from "node:test";
import {
  MIN_NOTIFY_INTERVAL_MINUTES,
  MIN_NOTIFY_LEAD_MINUTES,
  activeBlock,
  applyStartedAt,
  recoverActiveFast,
  blockDurationSeconds,
  blockEndsAt,
  clampStartedAt,
  buildNotificationPayload,
  fastingNotificationOptions,
  listUpcomingFastingEvents,
  MAX_SCHEDULED_FASTING_EVENTS,
  buildNotifyContext,
  buildNotifySnapshot,
  buildPreviewNotificationPayload,
  previewNotifyEvent,
  resolveFastingPreviewBlock,
  closeBlock,
  createBlock,
  formatElapsed,
  formatElapsedClock,
  formatWeightLabel,
  hoursForKind,
  interpolateMessage,
  isAlmostDone,
  isBlockComplete,
  isReminderDue,
  latestRegisteredWeight,
  nextKind,
  normalizeFastingBlock,
  parseDatetimeLocalValue,
  normalizeHours,
  normalizeIntervalMinutes,
  normalizeLeadMinutes,
  normalizePreferences,
  pendingNotifyEvents,
  remainingMs,
  resolveCycle,
  statusLabel,
  toDatetimeLocalValue
} from "../fasting.js";

test("normalizeHours clamps to 1–48", () => {
  assert.equal(normalizeHours(12), 12);
  assert.equal(normalizeHours(0), 1);
  assert.equal(normalizeHours(60), 48);
  assert.equal(normalizeHours("8"), 8);
  assert.equal(normalizeHours("nope", 12), 12);
});

test("normalizeLeadMinutes floors at 10", () => {
  assert.equal(normalizeLeadMinutes(10), 10);
  assert.equal(normalizeLeadMinutes(7), MIN_NOTIFY_LEAD_MINUTES);
  assert.equal(normalizeLeadMinutes("30"), 30);
});

test("normalizeIntervalMinutes snaps to 5-minute steps", () => {
  assert.equal(normalizeIntervalMinutes(5), 5);
  assert.equal(normalizeIntervalMinutes(7), 5);
  assert.equal(normalizeIntervalMinutes(8), 10);
  assert.equal(normalizeIntervalMinutes(3), MIN_NOTIFY_INTERVAL_MINUTES);
  assert.equal(normalizeIntervalMinutes("15"), 15);
});

test("status labels and cycle kinds", () => {
  assert.equal(statusLabel("eating"), "Eating");
  assert.equal(statusLabel("fasting"), "Fasting");
  assert.equal(nextKind("fasting"), "eating");
  assert.equal(nextKind("eating"), "fasting");
});

test("preferences default to a 12h fast / 8h eat cycle", () => {
  const prefs = normalizePreferences({});
  assert.equal(prefs.fastingHours, 12);
  assert.equal(prefs.eatingHours, 8);
  assert.equal(hoursForKind(prefs, "fasting"), 12);
  assert.equal(hoursForKind(prefs, "eating"), 8);
  assert.equal(prefs.notifyLeadMinutes, 10);
  assert.equal(prefs.notifyIntervalMinutes, 10);
});

test("legacy interval minutes become the almost-done lead when lead is missing", () => {
  const prefs = normalizePreferences({ notifyIntervalMinutes: 15 });
  assert.equal(prefs.notifyLeadMinutes, 15);
  assert.equal(prefs.notifyIntervalMinutes, 15);
});

test("formatElapsed uses compact units", () => {
  assert.equal(formatElapsed(0), "0s");
  assert.equal(formatElapsed(45000), "45s");
  assert.equal(formatElapsed(125000), "2m 05s");
  assert.equal(formatElapsed(5 * 60 * 60 * 1000 + 12 * 60 * 1000), "5h 12m");
});

test("formatElapsedClock is zero-padded", () => {
  assert.equal(formatElapsedClock(0), "00:00:00");
  assert.equal(formatElapsedClock(3661000), "01:01:01");
});

test("latestRegisteredWeight prefers createdAt over older dates", () => {
  const entries = [
    { id: "old", date: "2026-08-14", weight: 200, createdAt: "2026-08-14T08:00:00.000Z" },
    { id: "new", date: "2026-08-13", weight: 198.4, createdAt: "2026-08-15T09:00:00.000Z" }
  ];
  assert.deepEqual(latestRegisteredWeight(entries), {
    weight: 198.4,
    date: "2026-08-13",
    createdAt: "2026-08-15T09:00:00.000Z"
  });
  assert.equal(formatWeightLabel(latestRegisteredWeight(entries), "lb"), "198.4 lb");
  assert.equal(latestRegisteredWeight([]), null);
  assert.equal(formatWeightLabel(null), "—");
});

test("interpolateMessage fills cycle tokens including weight", () => {
  const text = interpolateMessage("{event}: {status} · {remaining} left · next {next}. Weight {weight}.", {
    event: "Almost done",
    status: "Fasting",
    remaining: "10m 00s",
    next: "Eating",
    weight: "192.4 lb"
  });
  assert.equal(text, "Almost done: Fasting · 10m 00s left · next Eating. Weight 192.4 lb.");
  assert.equal(interpolateMessage("Weight {weight}", {}), "Weight —");
});

test("remaining time and almost-done use the planned hours", () => {
  const prefs = normalizePreferences({ fastingHours: 12, notifyLeadMinutes: 10 });
  const block = createBlock({
    id: "fast-1",
    kind: "fasting",
    hours: 12,
    startedAt: "2026-08-15T10:00:00.000Z"
  });
  assert.equal(blockEndsAt(block, prefs), "2026-08-15T22:00:00.000Z");
  assert.equal(remainingMs(block, "2026-08-15T21:50:00.000Z", prefs), 10 * 60 * 1000);
  assert.equal(isAlmostDone(block, "2026-08-15T21:49:00.000Z", prefs), false);
  assert.equal(isAlmostDone(block, "2026-08-15T21:50:00.000Z", prefs), true);
  assert.equal(isBlockComplete(block, "2026-08-15T21:59:00.000Z", prefs), false);
  assert.equal(isBlockComplete(block, "2026-08-15T22:00:00.000Z", prefs), true);
});

test("started-at helpers parse local values and reject the future", () => {
  const local = "2026-08-15T06:30";
  const iso = parseDatetimeLocalValue(local);
  assert.equal(iso, new Date(2026, 7, 15, 6, 30, 0, 0).toISOString());
  assert.equal(toDatetimeLocalValue(iso), local);
  assert.equal(
    parseDatetimeLocalValue("2026-08-15T06:30:00"),
    new Date(2026, 7, 15, 6, 30, 0, 0).toISOString()
  );

  const now = "2026-08-15T12:00:00.000Z";
  assert.equal(clampStartedAt("2026-08-15T10:00:00.000Z", now), "2026-08-15T10:00:00.000Z");
  assert.equal(clampStartedAt("2026-08-15T13:00:00.000Z", now), now);
  assert.equal(clampStartedAt("not-a-date", now), now);

  const block = applyStartedAt(
    createBlock({ id: "fast-1", kind: "fasting", hours: 12, startedAt: "2026-08-15T12:00:00.000Z" }),
    "2026-08-15T08:00:00.000Z",
    now
  );
  assert.equal(block.startedAt, "2026-08-15T08:00:00.000Z");
  assert.equal(remainingMs(block, now, { fastingHours: 12 }), 8 * 60 * 60 * 1000);

  const saved = "2026-08-15T12:00:00.000Z";
  assert.equal(parseDatetimeLocalValue(saved), saved);
  assert.equal(parseDatetimeLocalValue(saved, now), saved);
  assert.equal(normalizeFastingBlock({
    id: "fast-1",
    kind: "fasting",
    hours: 12,
    startedAt: saved,
    endedAt: null
  }, now).startedAt, saved);

  const preview = buildPreviewNotificationPayload({
    preferences: { notifyMessage: "{remaining}", fastingHours: 12 },
    block,
    weightLabel: "—",
    now
  });
  assert.equal(preview.body, "8h 00m");
});

test("refresh recovery keeps a backdated active fast", () => {
  const now = "2026-08-15T11:27:00.000Z";
  const startedAt = parseDatetimeLocalValue("2026-08-14T20:00");
  const saved = applyStartedAt(createBlock({
    id: "fast-1",
    kind: "fasting",
    hours: 16,
    startedAt
  }), startedAt, now);

  const fromStore = recoverActiveFast({
    blocks: [saved],
    backup: null,
    draft: "",
    preferences: { fastingHours: 16, eatingHours: 8 },
    now
  });
  assert.equal(fromStore.created, false);
  assert.equal(fromStore.active?.id, "fast-1");
  assert.equal(fromStore.active.startedAt, saved.startedAt);
  assert.equal(remainingMs(fromStore.active, now, { fastingHours: 16 }), remainingMs(saved, now, { fastingHours: 16 }));

  const fromBackup = recoverActiveFast({
    blocks: [],
    backup: saved,
    draft: "",
    preferences: { fastingHours: 16, eatingHours: 8 },
    now
  });
  assert.equal(fromBackup.created, true);
  assert.equal(fromBackup.active?.startedAt, saved.startedAt);

  const fromDraft = recoverActiveFast({
    blocks: [],
    backup: null,
    draft: "2026-08-14T20:00",
    preferences: { fastingHours: 16, eatingHours: 8 },
    now,
    id: "fast-draft"
  });
  assert.equal(fromDraft.created, true);
  assert.equal(fromDraft.active?.startedAt, startedAt);
  assert.equal(fromDraft.active?.kind, "fasting");
});

test("create and close blocks keep planned hours", () => {
  const block = createBlock({
    id: "fast-1",
    kind: "fasting",
    hours: 12,
    startedAt: "2026-08-15T10:00:00.000Z"
  });
  assert.equal(block.endedAt, null);
  assert.equal(block.hours, 12);
  const closed = closeBlock(block, "2026-08-15T22:00:00.000Z");
  assert.equal(closed.endedAt, "2026-08-15T22:00:00.000Z");
  assert.equal(blockDurationSeconds(closed), 12 * 60 * 60);
  assert.equal(activeBlock([closed]), null);
  assert.equal(activeBlock([block])?.id, "fast-1");
});

test("resolveCycle walks fasting then eating hours", () => {
  const prefs = normalizePreferences({ fastingHours: 12, eatingHours: 8 });
  const start = createBlock({
    id: "fast-1",
    kind: "fasting",
    hours: 12,
    startedAt: "2026-08-15T10:00:00.000Z"
  });
  const afterFast = resolveCycle([start], prefs, "2026-08-15T22:00:00.000Z", () => "eat-1");
  const eating = activeBlock(afterFast.blocks);
  assert.equal(eating.kind, "eating");
  assert.equal(eating.hours, 8);
  assert.equal(eating.startedAt, "2026-08-15T22:00:00.000Z");
  assert.equal(afterFast.events.map((event) => event.type).join(","), "ended,started");

  const afterEat = resolveCycle(afterFast.blocks, prefs, "2026-08-16T06:00:00.000Z", () => "fast-2");
  const fasting = activeBlock(afterEat.blocks);
  assert.equal(fasting.kind, "fasting");
  assert.equal(fasting.hours, 12);
  assert.equal(fasting.startedAt, "2026-08-16T06:00:00.000Z");
});

test("pending notify events fire at start and almost-done", () => {
  const block = createBlock({
    id: "fast-1",
    kind: "fasting",
    hours: 12,
    startedAt: "2026-08-15T10:00:00.000Z"
  });
  const startEvents = pendingNotifyEvents(block, { notifyLeadMinutes: 10 }, "2026-08-15T10:00:00.000Z");
  assert.deepEqual(startEvents, ["started"]);

  const mid = pendingNotifyEvents(
    block,
    {
      notifyLeadMinutes: 10,
      notifyIntervalMinutes: 10,
      lastStartedBlockId: "fast-1",
      lastRemindedAt: "2026-08-15T11:55:00.000Z"
    },
    "2026-08-15T12:00:00.000Z"
  );
  assert.deepEqual(mid, []);

  const reminder = pendingNotifyEvents(
    block,
    { notifyLeadMinutes: 10, notifyIntervalMinutes: 5, lastStartedBlockId: "fast-1" },
    "2026-08-15T10:05:00.000Z"
  );
  assert.deepEqual(reminder, ["reminder"]);

  const ending = pendingNotifyEvents(
    block,
    {
      notifyLeadMinutes: 10,
      notifyIntervalMinutes: 10,
      lastStartedBlockId: "fast-1",
      lastRemindedAt: "2026-08-15T21:45:00.000Z"
    },
    "2026-08-15T21:50:00.000Z"
  );
  assert.deepEqual(ending, ["ending"]);

  const both = pendingNotifyEvents(
    block,
    {
      notifyLeadMinutes: 10,
      notifyIntervalMinutes: 5,
      lastStartedBlockId: "fast-1",
      lastRemindedAt: "2026-08-15T21:45:00.000Z"
    },
    "2026-08-15T21:50:00.000Z"
  );
  assert.deepEqual(both, ["reminder", "ending"]);
});

test("interval reminders are due on 5-minute steps from start or last ping", () => {
  const start = "2026-08-15T10:00:00.000Z";
  assert.equal(isReminderDue("", 5, "2026-08-15T10:04:00.000Z", start), false);
  assert.equal(isReminderDue("", 5, "2026-08-15T10:05:00.000Z", start), true);
  assert.equal(isReminderDue("2026-08-15T10:05:00.000Z", 5, "2026-08-15T10:09:00.000Z", start), false);
  assert.equal(isReminderDue("2026-08-15T10:05:00.000Z", 5, "2026-08-15T10:10:00.000Z", start), true);
});

test("preview payload uses the same template and event the sample would show", () => {
  const preferences = {
    notifyMessage: "{event}: {status} · {remaining} left · next {next}. Weight {weight}.",
    fastingHours: 12,
    eatingHours: 8,
    notifyLeadMinutes: 10
  };
  const running = createBlock({
    id: "fast-1",
    kind: "fasting",
    hours: 12,
    startedAt: "2026-08-15T10:00:00.000Z"
  });
  const now = "2026-08-15T12:00:00.000Z";
  assert.equal(previewNotifyEvent(running, preferences, now), "Reminder");
  assert.equal(
    buildPreviewNotificationPayload({
      preferences,
      block: running,
      weightLabel: "192.4 lb",
      now
    }).body,
    "Reminder: Fasting · 10h 00m left · next Eating. Weight 192.4 lb."
  );

  const ending = buildPreviewNotificationPayload({
    preferences,
    block: running,
    weightLabel: "192.4 lb",
    now: "2026-08-15T21:50:00.000Z"
  });
  assert.equal(ending.body, "Almost done: Fasting · 10m 00s left · next Eating. Weight 192.4 lb.");

  const idle = resolveFastingPreviewBlock({
    blocks: [],
    preferences,
    now: "2026-08-15T10:00:00.000Z"
  });
  assert.equal(idle.idle, true);
  assert.equal(
    previewNotifyEvent(idle.block, preferences, "2026-08-15T10:00:00.000Z", { idle: true }),
    "Starting"
  );

  const drafted = resolveFastingPreviewBlock({
    blocks: [],
    startedAtDraft: "2026-08-15T08:00",
    preferences,
    now: "2026-08-15T12:00:00.000Z"
  });
  assert.equal(drafted.idle, false);
  assert.equal(drafted.block.startedAt, parseDatetimeLocalValue("2026-08-15T08:00"));
});

test("notification payload uses the configured message and latest weight", () => {
  const payload = buildNotificationPayload({
    preferences: {
      notifyMessage: "{event}: {status} · next {next} · {weight}",
      fastingHours: 12,
      eatingHours: 8
    },
    block: createBlock({
      kind: "fasting",
      hours: 12,
      startedAt: "2026-08-15T10:00:00.000Z"
    }),
    weightLabel: "192.4 lb",
    now: "2026-08-15T21:50:00.000Z",
    event: "Almost done"
  });
  assert.equal(payload.title, "Lifti");
  assert.equal(payload.body, "Almost done: Fasting · next Eating · 192.4 lb");
  assert.equal(payload.tag, "lifti-fasting-ending");
  const options = fastingNotificationOptions(payload, { timestamp: 1770000000000 });
  assert.equal(options.requireInteraction, true);
  assert.equal(options.silent, false);
  assert.deepEqual(options.vibrate, [240, 120, 240, 120, 360]);
  assert.equal(options.renotify, true);
  assert.equal(options.tag, "lifti-fasting-ending-1770000000000");
});

test("upcoming fasting events pre-schedule reminders plus end/start pings", () => {
  const snapshot = {
    enabled: true,
    startedAt: "2026-08-15T10:00:00.000Z",
    hours: 12,
    nextHours: 8,
    intervalMinutes: 60,
    leadMinutes: 10,
    lastRemindedAt: "",
    lastWarnedBlockId: "",
    kind: "fasting",
    nextKind: "eating"
  };
  const events = listUpcomingFastingEvents(snapshot, "2026-08-15T10:00:00.000Z");
  assert.equal(events[0].kind, "Reminder");
  assert.equal(events[0].at, Date.parse("2026-08-15T11:00:00.000Z"));
  assert.ok(events.some((event) => event.kind === "Almost done"));
  assert.ok(events.some((event) => event.kind === "Starting"));
  assert.ok(events.length <= MAX_SCHEDULED_FASTING_EVENTS);

  const dense = listUpcomingFastingEvents({
    ...snapshot,
    intervalMinutes: 5
  }, "2026-08-15T10:00:00.000Z");
  assert.equal(dense.length, MAX_SCHEDULED_FASTING_EVENTS);
  assert.ok(dense.some((event) => event.kind === "Almost done"));
  assert.ok(dense.some((event) => event.kind === "Starting"));
  assert.equal(dense.filter((event) => event.kind === "Reminder").length, MAX_SCHEDULED_FASTING_EVENTS - 2);
});

test("notify snapshot is disabled when no block is running", () => {
  const snapshot = buildNotifySnapshot({
    preferences: { notifyEnabled: true, fastingHours: 12, eatingHours: 8 },
    block: null,
    weightLabel: "192.4 lb"
  });
  assert.equal(snapshot.enabled, false);
  const running = buildNotifySnapshot({
    preferences: { notifyEnabled: true, lastStartedBlockId: "eat-1" },
    block: createBlock({
      id: "eat-1",
      kind: "eating",
      hours: 8,
      startedAt: "2026-08-15T10:00:00.000Z"
    }),
    weightLabel: "192.4 lb"
  });
  assert.equal(running.enabled, true);
  assert.equal(running.kind, "eating");
  assert.equal(running.nextKind, "fasting");
  assert.equal(running.hours, 8);
  assert.equal(running.nextHours, 12);
  assert.equal(running.endsAt, "2026-08-15T18:00:00.000Z");
  assert.equal(running.intervalMinutes, 10);
  assert.equal(running.leadMinutes, 10);
  assert.equal(running.lastRemindedAt, "");
});

test("buildNotifyContext maps kind to the next period", () => {
  const context = buildNotifyContext({
    kind: "eating",
    hours: 8,
    startedAt: "2026-08-15T10:00:00.000Z",
    now: "2026-08-15T10:05:00.000Z",
    weightLabel: "200.0 lb",
    event: "Starting",
    preferences: { eatingHours: 8, fastingHours: 12 }
  });
  assert.equal(context.status, "Eating");
  assert.equal(context.next, "Fasting");
  assert.equal(context.kind, "eating");
  assert.equal(context.hours, "8h");
  assert.equal(context.elapsed, "5m 00s");
  assert.equal(context.event, "Starting");
});
