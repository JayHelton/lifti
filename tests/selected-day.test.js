import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSelectedDay } from "../completions.js";

const templates = [
  { id: "day-1", day: 1, name: "Day 1" },
  { id: "day-3", day: 3, name: "Day 3" },
  { id: "day-5", day: 5, name: "Day 5" }
];

test("normalizeSelectedDay keeps valid cached day", () => {
  assert.equal(normalizeSelectedDay(3, templates), 3);
});

test("normalizeSelectedDay recovers to nearest valid day", () => {
  assert.equal(normalizeSelectedDay(4, templates), 3);
  assert.equal(normalizeSelectedDay(2, templates), 3);
  assert.equal(normalizeSelectedDay(99, templates), 5);
});

test("normalizeSelectedDay defaults to 1 when no templates exist", () => {
  assert.equal(normalizeSelectedDay(7, []), 1);
});

test("selected day persistence key behavior uses nearest valid day", () => {
  const storage = new Map();
  const key = "lifti:selectedDay";

  storage.set(key, "4");
  const cached = Number(storage.get(key)) || 1;
  const normalized = normalizeSelectedDay(cached, templates);

  assert.equal(cached, 4);
  assert.equal(normalized, 3);
  storage.set(key, String(normalized));
  assert.equal(storage.get(key), "3");
});
