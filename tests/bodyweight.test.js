import assert from "node:assert/strict";
import test from "node:test";
import { formatTrend, sortBodyweightAscending, weightTrend } from "../bodyweight.js";

test("weightTrend returns difference from first entry in window", () => {
  const items = [
    { id: "b", date: "2026-08-05", weight: 200 },
    { id: "a", date: "2026-08-01", weight: 198 }
  ];
  assert.equal(weightTrend(items, 7), 2);
});

test("weightTrend returns null without enough data", () => {
  assert.equal(weightTrend([{ id: "a", date: "2026-08-05", weight: 200 }], 7), null);
  assert.equal(weightTrend([], 7), null);
});

test("formatTrend formats signed pounds", () => {
  assert.equal(formatTrend(null), "None");
  assert.equal(formatTrend(0), "0.0 lb");
  assert.equal(formatTrend(1.5, (value, digits) => value.toFixed(digits)), "+1.5 lb");
  assert.equal(formatTrend(-2, (value, digits) => value.toFixed(digits)), "-2.0 lb");
});

test("sortBodyweightAscending sorts by date", () => {
  const sorted = sortBodyweightAscending([
    { id: "b", date: "2026-08-05", weight: 200 },
    { id: "a", date: "2026-08-01", weight: 198 }
  ]);
  assert.deepEqual(sorted.map((item) => item.id), ["a", "b"]);
});
