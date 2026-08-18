import assert from "node:assert/strict";
import test from "node:test";
import { buildActiveProgramExport, validateProgramData } from "../program-io.js";

test("validateProgramData accepts templates alias", () => {
  const program = validateProgramData({
    program: "Demo",
    description: "demo program",
    templates: [
      {
        id: "day-1",
        day: 1,
        name: "Day 1",
        exercises: [{ name: "Squat", sets: [{ targetWeight: 135, targetReps: 5, amrap: false }] }]
      }
    ]
  });
  assert.equal(program.program, "Demo");
  assert.equal(program.description, "demo program");
  assert.equal(program.days.length, 1);
  assert.equal(program.days[0].name, "Day 1");
});

test("validateProgramData rejects full backups", () => {
  assert.throws(
    () => validateProgramData({ stores: { templates: [] } }),
    /full backup/i
  );
});

test("buildActiveProgramExport round-trips days", () => {
  const days = [
    {
      id: "day-1",
      day: 1,
      name: "Day 1",
      exercises: [{ name: "Bench Press", sets: [{ targetWeight: 135, targetReps: 5, amrap: false }] }],
      programMeta: { program: "Demo" }
    }
  ];
  const exported = buildActiveProgramExport(days, { program: "Demo" });
  const program = validateProgramData(exported);
  assert.equal(program.days[0].exercises[0].name, "Bench Press");
});

test("validateProgramData rejects duplicate day numbers", () => {
  const day = (id) => ({
    id,
    day: 1,
    name: id,
    exercises: [{ name: "Squat", sets: [{ targetWeight: 135, targetReps: 5 }] }]
  });
  assert.throws(
    () => validateProgramData({ program: "Dupe", days: [day("a"), day("b")] }),
    /more than one day numbered 1/i
  );
  assert.throws(() => validateProgramData([day("a"), day("b")]), /more than one day numbered 1/i);
});
