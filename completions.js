function isRunSet(set) {
  return Boolean(set) && (
    "targetDistance" in set ||
    "targetDurationSeconds" in set ||
    "actualDistance" in set ||
    "actualDurationSeconds" in set
  );
}

export function isRunExercise(exercise) {
  return exercise?.type === "run" || (exercise?.sets || []).some((set) => isRunSet(set));
}

export function stableProgramId(settings = {}, templates = []) {
  const fromSettings = settings?.program;
  if (fromSettings) return String(fromSettings);
  const fromMeta = templates.find((template) => template?.programMeta?.program)?.programMeta?.program;
  if (fromMeta) return String(fromMeta);
  return "program";
}

export function stableProgramName(settings = {}, templates = []) {
  const programId = stableProgramId(settings, templates);
  if (programId !== "program") return programId;
  return "Program";
}

export function stableDayId(template, dayNumber) {
  if (template?.id) return String(template.id);
  const day = Number(dayNumber ?? template?.day) || 1;
  return `day-${day}`;
}

export function stableExerciseId(dayId, exerciseIndex) {
  return `ex-${dayId}-${Number(exerciseIndex) || 0}`;
}

export function makeCompletionId(programId, programDayId, exerciseId) {
  return `${programId}::${programDayId}::${exerciseId}`;
}

function formatDurationSeconds(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (!total) return "";
  const minutes = Math.round(total / 60);
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60);
    const remainder = minutes % 60;
    return remainder ? `${hours} hr ${remainder} min` : `${hours} hr`;
  }
  return `${minutes} min`;
}

function formatDistanceMiles(distance) {
  const miles = Number(distance) || 0;
  if (!miles) return "";
  return `${miles} mi`;
}

function setsAreIdentical(sets, { run = false } = {}) {
  if (!sets?.length) return true;
  const first = sets[0];
  return sets.every((set) => {
    if (run) {
      return Number(set.targetDistance) === Number(first.targetDistance) &&
        Number(set.targetDurationSeconds) === Number(first.targetDurationSeconds);
    }
    return Number(set.targetWeight) === Number(first.targetWeight) &&
      Number(set.targetReps) === Number(first.targetReps) &&
      Boolean(set.amrap) === Boolean(first.amrap);
  });
}

function formatRunPrescription(sets) {
  const parts = [];
  const totalDistance = sets.reduce((sum, set) => sum + (Number(set.targetDistance) || 0), 0);
  const totalDuration = sets.reduce((sum, set) => sum + (Number(set.targetDurationSeconds) || 0), 0);
  if (totalDuration) parts.push(formatDurationSeconds(totalDuration));
  if (totalDistance) parts.push(formatDistanceMiles(totalDistance));
  if (!parts.length) return "Run";
  return parts.join(" · ");
}

function formatStrengthPrescription(sets) {
  if (!sets?.length) return "";

  if (setsAreIdentical(sets, { run: false })) {
    const set = sets[0];
    const parts = [`${sets.length} sets`];
    const reps = Number(set.targetReps) || 0;
    const weight = Number(set.targetWeight) || 0;
    if (reps) parts.push(`${reps}${set.amrap ? "+" : ""} reps`);
    if (weight) parts.push(`${weight} lb`);
    return parts.join(" · ");
  }

  return sets.map((set, index) => {
    const weight = Number(set.targetWeight) || 0;
    const reps = Number(set.targetReps) || 0;
    const repLabel = reps ? `${reps}${set.amrap ? "+" : ""}` : "";
    if (weight && repLabel) return `Set ${index + 1} · ${weight} lb × ${repLabel}`;
    if (weight) return `Set ${index + 1} · ${weight} lb`;
    if (repLabel) return `Set ${index + 1} · ${repLabel} reps`;
    return `Set ${index + 1}`;
  }).join("\n");
}

export function formatPrescription(exercise) {
  const sets = Array.isArray(exercise?.sets) ? exercise.sets : [];
  if (!sets.length) return "";
  if (isRunExercise(exercise)) return formatRunPrescription(sets);
  return formatStrengthPrescription(sets);
}

export function buildCompletionRecord({
  programId,
  programName,
  day,
  exercise,
  exerciseIndex,
  completedAt = new Date().toISOString()
}) {
  const programDayNumber = Number(day?.day) || 1;
  const programDayId = stableDayId(day, programDayNumber);
  const exerciseId = stableExerciseId(programDayId, exerciseIndex);
  return {
    id: makeCompletionId(programId, programDayId, exerciseId),
    programId,
    programName,
    programDayId,
    programDayNumber,
    programDayName: String(day?.name || `Day ${programDayNumber}`),
    exerciseId,
    exerciseName: String(exercise?.name || "Exercise"),
    prescription: formatPrescription(exercise),
    completedAt
  };
}

export function normalizeSelectedDay(selectedDay, templates = []) {
  const days = [...new Set(
    templates
      .map((template) => Number(template.day))
      .filter((day) => Number.isFinite(day))
  )].sort((a, b) => a - b);

  if (!days.length) return 1;

  const target = Number(selectedDay);
  if (days.includes(target)) return target;

  const medianDay = days[Math.floor(days.length / 2)];
  let smallestDistance = Infinity;
  for (const day of days) {
    smallestDistance = Math.min(smallestDistance, Math.abs(target - day));
  }

  const tiedDays = days.filter((day) => Math.abs(target - day) === smallestDistance);
  return tiedDays.reduce((best, day) => {
    const bestDistanceToMedian = Math.abs(best - medianDay);
    const dayDistanceToMedian = Math.abs(day - medianDay);
    if (dayDistanceToMedian < bestDistanceToMedian) return day;
    if (dayDistanceToMedian > bestDistanceToMedian) return best;
    return day < best ? day : best;
  });
}

export function isExerciseCompleted(completions, completionId) {
  return (completions || []).some((completion) => completion.id === completionId);
}

export function addCompletion(completions, record) {
  const list = Array.isArray(completions) ? [...completions] : [];
  if (list.some((completion) => completion.id === record.id)) return list;
  list.push(record);
  return list;
}

export function removeCompletion(completions, completionId) {
  return (completions || []).filter((completion) => completion.id !== completionId);
}
