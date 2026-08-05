import test from "node:test";
import assert from "node:assert/strict";
import {
  addCompletion,
  buildCompletionRecord,
  formatPrescription,
  isExerciseCompleted,
  makeCompletionId,
  removeCompletion,
  stableDayId,
  stableExerciseId,
  stableProgramId
} from "../completions.js";

const settings = { program: "5/3/1" };
const templates = [{ id: "template-day-1", day: 1, programMeta: { program: "5/3/1" } }];
const day = {
  id: "template-day-1",
  day: 1,
  name: "Bench Day",
  exercises: [
    {
      name: "Bench Press",
      sets: [
        { targetWeight: 185, targetReps: 5, amrap: false },
        { targetWeight: 185, targetReps: 5, amrap: false },
        { targetWeight: 185, targetReps: 5, amrap: false }
      ]
    },
    {
      name: "Mixed Press",
      sets: [
        { targetWeight: 185, targetReps: 5, amrap: false },
        { targetWeight: 205, targetReps: 3, amrap: false }
      ]
    },
    {
      name: "Easy Run",
      type: "run",
      sets: [{ targetDistance: 3, targetDurationSeconds: 1800 }]
    }
  ]
};

test("stable IDs are identical across calls", () => {
  const programId = stableProgramId(settings, templates);
  const dayId = stableDayId(day, day.day);
  const exerciseId = stableExerciseId(dayId, 0);
  const completionId = makeCompletionId(programId, dayId, exerciseId);

  assert.equal(programId, "5/3/1");
  assert.equal(dayId, "template-day-1");
  assert.equal(exerciseId, "ex-template-day-1-0");
  assert.equal(completionId, "5/3/1::template-day-1::ex-template-day-1-0");
  assert.equal(stableProgramId(settings, templates), programId);
  assert.equal(stableDayId(day, day.day), dayId);
  assert.equal(stableExerciseId(dayId, 0), exerciseId);
});

test("completion create is idempotent", () => {
  const record = buildCompletionRecord({
    programId: "5/3/1",
    programName: "5/3/1",
    day,
    exercise: day.exercises[0],
    exerciseIndex: 0,
    completedAt: "2026-08-05T10:00:00.000Z"
  });

  const first = addCompletion([], record);
  const second = addCompletion(first, record);

  assert.equal(first.length, 1);
  assert.equal(second.length, 1);
  assert.equal(second[0].id, record.id);
  assert.equal(isExerciseCompleted(second, record.id), true);
});

test("uncheck removes matching completion", () => {
  const record = buildCompletionRecord({
    programId: "5/3/1",
    programName: "5/3/1",
    day,
    exercise: day.exercises[0],
    exerciseIndex: 0
  });
  const withCompletion = addCompletion([], record);
  const withoutCompletion = removeCompletion(withCompletion, record.id);

  assert.equal(withCompletion.length, 1);
  assert.equal(withoutCompletion.length, 0);
  assert.equal(isExerciseCompleted(withoutCompletion, record.id), false);
});

test("formatPrescription summarizes uniform and mixed sets", () => {
  assert.equal(
    formatPrescription(day.exercises[0]),
    "3 sets · 5 reps · 185 lb"
  );

  assert.equal(
    formatPrescription(day.exercises[1]),
    "Set 1 · 185 lb × 5\nSet 2 · 205 lb × 3"
  );

  assert.equal(
    formatPrescription(day.exercises[2]),
    "30 min · 3 mi"
  );
});
