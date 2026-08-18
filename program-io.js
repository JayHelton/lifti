function isObject(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function isExercise(value) {
  return isObject(value) && typeof value.name === "string" && Array.isArray(value.sets);
}

function isTemplateDay(value) {
  return isObject(value) &&
    typeof value.name === "string" &&
    Number.isFinite(Number(value.day)) &&
    Array.isArray(value.exercises) &&
    value.exercises.every(isExercise);
}

function normalizeTemplateDay(day, index) {
  const dayNumber = Number(day.day) || index + 1;
  return {
    ...day,
    id: day.id || `imported-day-${dayNumber}`,
    day: dayNumber,
    name: String(day.name || `Day ${dayNumber}`),
    exercises: day.exercises.map((exercise) => ({
      ...exercise,
      name: String(exercise.name || "Exercise"),
      sets: Array.isArray(exercise.sets) ? exercise.sets : []
    }))
  };
}

// The templates store indexes `day` as unique, so duplicates abort the write.
// Reject them here to give a readable reason instead of an IndexedDB error.
function assertUniqueDays(days) {
  const seen = new Set();
  for (const day of days) {
    if (seen.has(day.day)) {
      throw new Error(`Program has more than one day numbered ${day.day}. Day numbers must be unique.`);
    }
    seen.add(day.day);
  }
  return days;
}

export function isFullBackup(data) {
  return isObject(data) && isObject(data.stores);
}

export function validateProgramData(data) {
  if (Array.isArray(data)) {
    if (!data.length) throw new Error("Program must include at least one day.");
    if (!data.every(isTemplateDay)) {
      throw new Error("Each program day must include day, name, and exercises with sets.");
    }
    return {
      name: "Imported Program",
      description: "",
      program: "Imported Program",
      days: assertUniqueDays(data.map(normalizeTemplateDay))
    };
  }

  if (!isObject(data)) throw new Error("Program file must be a JSON object or day array.");

  if (isFullBackup(data)) {
    throw new Error("This file looks like a full backup. Use Import Backup instead.");
  }

  const days = Array.isArray(data.days)
    ? data.days
    : Array.isArray(data.templates)
      ? data.templates
      : null;
  if (!days?.length) {
    throw new Error("Program must include a non-empty days or templates array.");
  }
  if (!days.every(isTemplateDay)) {
    throw new Error("Each program day must include day, name, and exercises with sets.");
  }

  return {
    name: String(data.name || data.program || "Imported Program"),
    description: String(data.description || ""),
    program: String(data.program || data.name || "Imported Program"),
    days: assertUniqueDays(days.map(normalizeTemplateDay)),
    settings: isObject(data.settings) ? data.settings : undefined
  };
}

export function buildActiveProgramExport(templates = [], settings = {}) {
  const program = validateProgramData({
    name: settings?.program || templates[0]?.programMeta?.program || "Program",
    description: "",
    program: settings?.program || templates[0]?.programMeta?.program || "Program",
    days: templates
  });
  return {
    app: "Lifti",
    type: "program",
    exportedAt: new Date().toISOString(),
    name: program.name,
    description: program.description,
    program: program.program,
    days: program.days
  };
}
