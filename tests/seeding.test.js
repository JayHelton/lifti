import assert from "node:assert/strict";
import test from "node:test";
import { shouldSeedDefaults } from "../db.js";

test("seeds a genuinely empty database", () => {
  assert.equal(shouldSeedDefaults({ seeded: false, templateCount: 0, hasPreferences: false }), true);
});

test("skips seeding once the marker is set", () => {
  assert.equal(shouldSeedDefaults({ seeded: true, templateCount: 0, hasPreferences: false }), false);
});

test("never overwrites an existing program when the seeded marker is lost", () => {
  assert.equal(shouldSeedDefaults({ seeded: false, templateCount: 5, hasPreferences: true }), false);
  assert.equal(shouldSeedDefaults({ seeded: false, templateCount: 5, hasPreferences: false }), false);
});

test("keeps saved preferences even with no templates", () => {
  assert.equal(shouldSeedDefaults({ seeded: false, templateCount: 0, hasPreferences: true }), false);
});

test("treats missing arguments as an empty database", () => {
  assert.equal(shouldSeedDefaults(), true);
  assert.equal(shouldSeedDefaults({}), true);
});
