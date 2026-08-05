import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { validateProgramData } from "../program-io.js";
import {
  DEFAULT_SETTINGS,
  buildPowerliftingProgramExport,
  generatePowerliftingTemplates
} from "../programs.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const exportPath = join(root, "exports", "lifti-30-day-linear-squat-bench-weakness.json");

test("powerlifting generator produces the 30-day linear program", () => {
  const templates = generatePowerliftingTemplates(DEFAULT_SETTINGS);
  assert.equal(templates.length, 30);
  assert.equal(templates[0].name, "Day 1 - Squat + Bench (Volume 6s)");
  assert.equal(templates[1].name, "Day 2 - Weakness Targets (Phase 1)");
  assert.equal(templates[20].name, "Day 21 - Squat + Bench (Top Triple + Back-Offs)");
  assert.equal(templates[0].exercises[0].name, "Back Squat");
  assert.equal(templates[0].exercises[0].sets.length, 3);
  assert.equal(templates[0].exercises[0].sets[0].targetWeight, 205);
  assert.equal(templates[0].exercises[1].sets.length, 4);
  assert.equal(templates[0].exercises[1].sets[0].targetWeight, 145);
  assert.equal(templates[20].exercises[0].name, "Back Squat — Top Set");
  assert.equal(templates[20].exercises[0].sets[0].targetReps, 3);
  assert.equal(templates[20].exercises[1].sets.length, 2);
  assert.equal(templates[0].programMeta.program, "30-Day Linear Squat/Bench + Weakness");
  assert.equal(templates[1].programMeta.weaknessExposure, 1);
});

test("powerlifting loads scale with maxes", () => {
  const templates = generatePowerliftingTemplates({
    powerlifting: { "Back Squat": 630, "Bench Press": 450 }
  });
  assert.equal(templates[0].exercises[0].sets[0].targetWeight, 410);
  assert.equal(templates[0].exercises[1].sets[0].targetWeight, 290);
});

test("shipped export imports through program-io templates key", () => {
  const payload = JSON.parse(readFileSync(exportPath, "utf8"));
  const program = validateProgramData(payload);
  assert.equal(program.program, "30-Day Linear Squat/Bench + Weakness");
  assert.equal(program.days.length, 30);
  assert.equal(program.days[0].id, "linear-30-day-day-1");
  assert.ok(program.description.includes("Thirty sequential"));
});

test("buildPowerliftingProgramExport includes days and templates", () => {
  const payload = buildPowerliftingProgramExport(DEFAULT_SETTINGS);
  assert.equal(payload.type, "program");
  assert.equal(payload.templates.length, 30);
  assert.equal(payload.days.length, 30);
  const program = validateProgramData(payload);
  assert.equal(program.days.length, 30);
});
