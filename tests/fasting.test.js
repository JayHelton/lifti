import assert from "node:assert/strict";
import test from "node:test";
import {
  MIN_NOTIFY_INTERVAL_MINUTES,
  activeBlock,
  blockDurationSeconds,
  buildNotificationPayload,
  buildNotifyContext,
  buildNotifySnapshot,
  closeBlock,
  createBlock,
  draftNoteForKind,
  formatElapsed,
  formatElapsedClock,
  formatWeightLabel,
  interpolateMessage,
  isNotificationDue,
  latestRegisteredWeight,
  normalizeIntervalMinutes,
  normalizePreferences,
  statusLabel
} from "../fasting.js";

test("normalizeIntervalMinutes floors at 10", () => {
  assert.equal(normalizeIntervalMinutes(10), 10);
  assert.equal(normalizeIntervalMinutes(7), MIN_NOTIFY_INTERVAL_MINUTES);
  assert.equal(normalizeIntervalMinutes("15"), 15);
  assert.equal(normalizeIntervalMinutes("nope"), 10);
  assert.equal(normalizeIntervalMinutes(10.4), 10);
  assert.equal(normalizeIntervalMinutes(10.6), 11);
});

test("status labels distinguish eating from not eating", () => {
  assert.equal(statusLabel("eating"), "Eating");
  assert.equal(statusLabel("fasting"), "Not eating");
  assert.equal(statusLabel("other"), "Not eating");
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

test("interpolateMessage fills tokens and blanks missing values", () => {
  const text = interpolateMessage("{status} for {elapsed}. Weight {weight}. {note}", {
    status: "Not eating",
    elapsed: "10m 00s",
    weight: "192.4 lb",
    note: "Black coffee"
  });
  assert.equal(text, "Not eating for 10m 00s. Weight 192.4 lb. Black coffee");
  assert.equal(interpolateMessage("Weight {weight}", {}), "Weight —");
});

test("notification is due only after a full interval from start or last ping", () => {
  const start = "2026-08-15T10:00:00.000Z";
  assert.equal(isNotificationDue("", 10, "2026-08-15T10:09:00.000Z", start), false);
  assert.equal(isNotificationDue("", 10, "2026-08-15T10:10:00.000Z", start), true);
  assert.equal(isNotificationDue("2026-08-15T10:10:00.000Z", 10, "2026-08-15T10:19:00.000Z", start), false);
  assert.equal(isNotificationDue("2026-08-15T10:10:00.000Z", 10, "2026-08-15T10:20:00.000Z", start), true);
  assert.equal(isNotificationDue("", 5, "2026-08-15T10:05:00.000Z", start), false);
});

test("create and close blocks keep free-form notes", () => {
  const block = createBlock({
    id: "fast-1",
    kind: "fasting",
    note: "Water and salt",
    startedAt: "2026-08-15T10:00:00.000Z"
  });
  assert.equal(block.endedAt, null);
  assert.equal(block.note, "Water and salt");
  const closed = closeBlock(block, "2026-08-15T18:00:00.000Z");
  assert.equal(closed.endedAt, "2026-08-15T18:00:00.000Z");
  assert.equal(blockDurationSeconds(closed), 8 * 60 * 60);
  assert.equal(activeBlock([closed]), null);
  assert.equal(activeBlock([block])?.id, "fast-1");
});

test("draft notes are free-form per block kind", () => {
  const prefs = normalizePreferences({
    eatingNote: "Lunch window, protein first",
    fastingNote: "Black coffee only"
  });
  assert.equal(draftNoteForKind(prefs, "eating"), "Lunch window, protein first");
  assert.equal(draftNoteForKind(prefs, "fasting"), "Black coffee only");
});

test("notification payload uses the configured message and latest weight", () => {
  const payload = buildNotificationPayload({
    preferences: {
      notifyMessage: "{status} · {elapsed} · {weight}",
      notifyIntervalMinutes: 10
    },
    block: createBlock({
      kind: "fasting",
      note: "OMAD prep",
      startedAt: "2026-08-15T10:00:00.000Z"
    }),
    weightLabel: "192.4 lb",
    now: "2026-08-15T12:30:00.000Z"
  });
  assert.equal(payload.title, "Lifti");
  assert.equal(payload.body, "Not eating · 2h 30m · 192.4 lb");
  assert.equal(payload.tag, "lifti-fasting-status");
});

test("notify snapshot is disabled when no block is running", () => {
  const snapshot = buildNotifySnapshot({
    preferences: { notifyEnabled: true, notifyIntervalMinutes: 10 },
    block: null,
    weightLabel: "192.4 lb"
  });
  assert.equal(snapshot.enabled, false);
  const running = buildNotifySnapshot({
    preferences: { notifyEnabled: true, lastNotifiedAt: "2026-08-15T10:10:00.000Z" },
    block: createBlock({ kind: "eating", startedAt: "2026-08-15T10:00:00.000Z" }),
    weightLabel: "192.4 lb"
  });
  assert.equal(running.enabled, true);
  assert.equal(running.kind, "eating");
  assert.equal(running.lastNotifiedAt, "2026-08-15T10:10:00.000Z");
});

test("buildNotifyContext maps kind to status text", () => {
  const context = buildNotifyContext({
    kind: "eating",
    note: "Dinner",
    startedAt: "2026-08-15T10:00:00.000Z",
    now: "2026-08-15T10:05:00.000Z",
    weightLabel: "200.0 lb"
  });
  assert.equal(context.status, "Eating");
  assert.equal(context.kind, "eating");
  assert.equal(context.elapsed, "5m 00s");
  assert.equal(context.note, "Dinner");
});
