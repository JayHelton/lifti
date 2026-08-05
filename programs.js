export const DEFAULT_EXERCISES = [
  "Back Squat",
  "Bench Press",
  "Bench Press Back-Off",
  "Paused Bench Press",
  "Squat",
  "Back Squat Back-Off",
  "Deadlift",
  "Conventional Deadlift",
  "Sumo Deadlift",
  "Optional Back-Off Deadlift",
  "Press",
  "Strict Press",
  "Overhead Press",
  "Barbell Row",
  "DB Row",
  "Pullups",
  "Pull-Ups",
  "Pull-Ups or Assisted Pull-Ups",
  "Chin-Ups or Neutral-Grip Pull-Ups",
  "Wide-Grip Lat Pulldowns",
  "Romanian Deadlift",
  "Leg Curl",
  "Hamstring Curls",
  "Romanian Deadlift or Leg Curl",
  "Leg Press or Narrow-Stance Squat",
  "Cable Fly",
  "Incline Dumbbell Press",
  "Flat DB Flyes or Pec Deck",
  "Lateral Raises",
  "Dumbbell Side Raises",
  "Triceps Pressdowns",
  "Triceps Pushdowns",
  "Weighted Dips",
  "Skull Crushers",
  "Triceps Extensions",
  "Dumbbell Curls",
  "Face Pulls or Rear Delt Flyes",
  "Face Pulls",
  "Lat Pulldown",
  "Barbell Curls",
  "Barbell Shrugs",
  "Hammer Curl",
  "Hammer Curls",
  "Dumbbell Hammer Curls",
  "Calf Raises",
  "Weighted Lunges",
  "Glute Ham Raises",
  "Good Mornings",
  "Barbell Hip Extensions / Hip Thrusts",
  "Single-Leg RDLs",
  "Plank or Weighted Abs",
  "Abs",
  "Core",
  "Rehab Work",
  "Cardio",
  "Cardio — Minutes",
  "Easy Run",
  "Mobility",
  "Back Squat — Top Set",
  "Back Squat — Back-Off",
  "Bench Press — Top Set",
  "Bench Press — Back-Off",
  "Upper Back — Choose Any",
  "Hamstrings — Choose Any",
  "Quads — Choose Any",
  "Glutes — Choose Any",
  "Triceps — Choose Any",
  "Biceps — Choose Any",
  "Serratus Anterior — Choose Any",
  "Lower Traps — Choose Any",
  "Core — Choose Any",
  "Calves — Choose Any",
  "Forearms — Choose Any"
];

export const DEFAULT_SETTINGS = {
  program: "5/3/1",
  cycle: 5,
  week: 2,
  unit: "lb",
  increment: 5,
  warmups: true,
  firstSetLast: true,
  trainingMaxes: {
    "Bench Press": 225,
    Squat: 315,
    Press: 135,
    Deadlift: 365
  },
  strongLifts: {
    Squat: 135,
    "Bench Press": 115,
    "Barbell Row": 95,
    "Overhead Press": 75,
    Deadlift: 185
  },
  powerlifting: {
    "Back Squat": 315,
    "Bench Press": 225
  }
};

const FIVE_THREE_ONE = {
  1: [
    [0.65, 5, false],
    [0.75, 5, false],
    [0.85, 5, true]
  ],
  2: [
    [0.7, 3, false],
    [0.8, 3, false],
    [0.9, 3, true]
  ],
  3: [
    [0.75, 5, false],
    [0.85, 3, false],
    [0.95, 1, true]
  ],
  4: [
    [0.4, 5, false],
    [0.5, 5, false],
    [0.6, 5, false]
  ]
};

const MAIN_LIFTS = [
  ["Bench Press", "Bench Day"],
  ["Squat", "Squat Day"],
  ["Press", "Press Day"],
  ["Deadlift", "Deadlift Day"]
];

const FIVE_THREE_ONE_BACKOFF = {
  percent: 0.5,
  sets: 5,
  reps: 10
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function mergeSettings(options = {}) {
  return {
    ...clone(DEFAULT_SETTINGS),
    ...options,
    trainingMaxes: {
      ...DEFAULT_SETTINGS.trainingMaxes,
      ...(options.trainingMaxes || {})
    },
    strongLifts: {
      ...DEFAULT_SETTINGS.strongLifts,
      ...(options.strongLifts || {})
    },
    powerlifting: {
      ...DEFAULT_SETTINGS.powerlifting,
      ...(options.powerlifting || {})
    }
  };
}

export function roundWeight(value, increment = 5) {
  const step = Number(increment) || 5;
  return Math.round(Number(value || 0) / step) * step;
}

function makeSet(targetWeight, targetReps, amrap = false) {
  return {
    targetWeight: Number(targetWeight) || 0,
    targetReps: Number(targetReps) || 0,
    amrap: Boolean(amrap)
  };
}

function workSetsForLift(lift, settings) {
  const tm = Number(settings.trainingMaxes[lift]) || 0;
  const week = Number(settings.week) || 1;
  const increment = Number(settings.increment) || 5;
  const sets = [];

  if (settings.warmups) {
    sets.push(
      makeSet(roundWeight(tm * 0.4, increment), 5),
      makeSet(roundWeight(tm * 0.5, increment), 5),
      makeSet(roundWeight(tm * 0.6, increment), 3)
    );
  }

  const work = FIVE_THREE_ONE[week] || FIVE_THREE_ONE[1];
  work.forEach(([percent, reps, amrap]) => {
    sets.push(makeSet(roundWeight(tm * percent, increment), reps, amrap));
  });

  if (settings.firstSetLast && week !== 4) {
    const backoffWeight = roundWeight(tm * FIVE_THREE_ONE_BACKOFF.percent, increment);
    for (let i = 0; i < FIVE_THREE_ONE_BACKOFF.sets; i += 1) {
      sets.push(makeSet(backoffWeight, FIVE_THREE_ONE_BACKOFF.reps));
    }
  }

  return sets;
}

function assistance(name, sets, targetWeight = 0, targetReps = 10) {
  return {
    name,
    sets: Array.from({ length: sets }, () => makeSet(targetWeight, targetReps))
  };
}

function run(name, distance = 0, durationMinutes = 0) {
  return {
    name,
    type: "run",
    sets: [{
      targetDistance: Number(distance) || 0,
      targetDurationSeconds: Math.max(0, Math.round((Number(durationMinutes) || 0) * 60))
    }]
  };
}

function template(id, day, name, exercises, programMeta = {}) {
  return { id, day, name, exercises, programMeta };
}

export function generate531Templates(options = {}) {
  const settings = mergeSettings(options);
  const templates = MAIN_LIFTS.map(([lift, label], index) =>
    template(`template-day-${index + 1}`, index + 1, label, [
      { name: lift, sets: workSetsForLift(lift, settings) }
    ], {
      program: "5/3/1",
      cycle: settings.cycle,
      week: settings.week,
      lift
    })
  );

  templates[0].exercises.push(assistance("DB Row", 3, 0, 10), assistance("Cable Fly", 3, 0, 12), assistance("Hammer Curl", 3, 0, 12));
  templates[1].exercises.push(assistance("Leg Curl", 4, 0, 12), assistance("Mobility", 2, 0, 10));
  templates[2].exercises.push(assistance("Pullups", 4, 0, 8), assistance("DB Row", 3, 0, 10));
  templates[3].exercises.push(assistance("Leg Curl", 4, 0, 12), assistance("Hammer Curl", 3, 0, 12));

  templates.push(
    template("template-day-5", 5, "Upper Assistance", [
      assistance("Bench Press", 5, roundWeight(settings.trainingMaxes["Bench Press"] * 0.6, settings.increment), 5),
      assistance("Pullups", 4, 0, 8),
      assistance("DB Row", 4, 0, 10)
    ], { program: "5/3/1", cycle: settings.cycle, week: settings.week }),
    template("template-day-6", 6, "Run / Recovery", [
      run("Easy Run", 0, 30),
      assistance("Mobility", 3, 0, 10)
    ], { program: "5/3/1", cycle: settings.cycle, week: settings.week }),
    template("template-day-7", 7, "Rest / Mobility", [
      assistance("Mobility", 3, 0, 10)
    ], { program: "5/3/1", cycle: settings.cycle, week: settings.week })
  );

  return templates;
}

export function generateStrongLiftsTemplates(options = {}) {
  const settings = mergeSettings(options);
  const w = settings.strongLifts;
  const program = "StrongLifts 5x5";
  const meta = {
    program,
    schedule: "Week 1 A/B/A, Week 2 B/A/B"
  };
  const workoutA = [
    run("1 Mile Easy Run Warmup", 1, 0),
    assistance("Squat", 5, w.Squat, 5),
    assistance("Bench Press", 5, w["Bench Press"], 5),
    assistance("Barbell Row", 5, w["Barbell Row"] ?? w["DB Row"], 5),
    assistance("Pull-Ups or Assisted Pull-Ups", 4, 0, 0),
    assistance("Incline Dumbbell Press", 2, 0, 12),
    assistance("Lateral Raises", 2, 0, 20),
    assistance("Triceps Pressdowns", 2, 0, 15),
    assistance("Dumbbell Curls", 2, 0, 15),
    assistance("Abs", 2, 0, 15),
    run("20 Minute Easy Run Cooldown", 0, 20)
  ];
  const workoutB = [
    run("1 Mile Easy Run Warmup", 1, 0),
    assistance("Squat", 5, w.Squat, 5),
    assistance("Overhead Press", 5, w["Overhead Press"] ?? w.Press, 5),
    assistance("Deadlift", 1, w.Deadlift, 5),
    assistance("Chin-Ups or Neutral-Grip Pull-Ups", 4, 0, 0),
    assistance("Romanian Deadlift or Leg Curl", 2, 0, 12),
    assistance("Face Pulls or Rear Delt Flyes", 2, 0, 20),
    assistance("Lat Pulldown", 2, 0, 15),
    assistance("Hammer Curls", 2, 0, 15),
    assistance("Calf Raises", 2, 0, 20),
    assistance("Core", 2, 0, 0),
    run("20 Minute Easy Run Cooldown", 0, 20)
  ];
  const cardioRehabCore = [
    run("40 Minute Cardio", 0, 40),
    assistance("Rehab Work", 3, 0, 10),
    assistance("Core", 3, 0, 10)
  ];

  return [
    template("template-day-1", 1, "StrongLifts A", clone(workoutA), meta),
    template("template-day-2", 2, "Cardio / Rehab / Core", clone(cardioRehabCore), meta),
    template("template-day-3", 3, "StrongLifts B", clone(workoutB), meta),
    template("template-day-4", 4, "Cardio / Rehab / Core", clone(cardioRehabCore), meta),
    template("template-day-5", 5, "StrongLifts A", clone(workoutA), meta),
    template("template-day-6", 6, "Cardio / Rehab / Core", clone(cardioRehabCore), meta),
    template("template-day-7", 7, "Rest", [], meta)
  ];
}

const POWERLIFTING_PROGRAM = "30-Day Linear Squat/Bench + Weakness";
const POWERLIFTING_DESCRIPTION = "Thirty sequential training sessions with squat and bench every other session, alternating with targeted weakness work. No fixed rest sessions are programmed; insert rest days when needed and resume with the next numbered template.";
const POWERLIFTING_SCHEDULE = "30 sequential sessions; insert rest days on demand without skipping templates";
const POWERLIFTING_REFERENCE_MAXES = {
  "Back Squat": 315,
  "Bench Press": 225
};

// Absolute working weights for the reference maxes above (15 main-lift exposures).
const POWERLIFTING_SQUAT_LOADS = [205, 210, 215, 220, 225, 230, 235, 240, 245, 250, 255, 260, 265, 270, 275];
const POWERLIFTING_BENCH_LOADS = [145, 150, 150, 155, 155, 160, 160, 165, 165, 170, 175, 180, 185, 190, 195];
const POWERLIFTING_SQUAT_BACKOFFS = [225, 230, 235, 240, 245];
const POWERLIFTING_BENCH_BACKOFFS = [155, 160, 165, 170, 175];

const POWERLIFTING_PHASE_NOTES = {
  1: "Establish technique and repeatable accessory loads with approximately 3 reps in reserve.",
  2: "Increase main-lift load and use small accessory load increases or higher reps.",
  3: "Practice heavier triples; add a third set to serratus, lower traps, biceps, and triceps."
};

const POWERLIFTING_WEAKNESS_NOTES = {
  1: "Establish loads at approximately 3 reps in reserve.",
  2: "Use a small load increase where possible; otherwise complete the higher rep target.",
  3: "Add a third set to the four highest-priority targets; keep 1–2 reps in reserve."
};

const POWERLIFTING_MAIN_NOTE = "Complete every prescribed rep with 1–2 reps in reserve. If a main lift is missed, repeat this template next time instead of advancing.";

const POWERLIFTING_LOWER_ACCESSORIES = ["Hamstrings — Choose Any", "Quads — Choose Any", "Glutes — Choose Any"];

function powerliftingMaxes(settings) {
  const p = settings.powerlifting || {};
  return {
    "Back Squat": Number(p["Back Squat"] ?? p.Squat ?? settings.trainingMaxes?.Squat) || 0,
    "Bench Press": Number(p["Bench Press"] ?? settings.trainingMaxes?.["Bench Press"]) || 0
  };
}

function scalePowerliftingWeight(referenceWeight, userMax, referenceMax, increment) {
  if (!referenceWeight) return 0;
  const ratio = (Number(userMax) || 0) / (Number(referenceMax) || 1);
  return roundWeight(referenceWeight * ratio, increment);
}

function powerliftingPhase(day) {
  if (day <= 10) return 1;
  if (day <= 20) return 2;
  return 3;
}

function powerliftingMainTitle(phase) {
  if (phase === 1) return "Squat + Bench (Volume 6s)";
  if (phase === 2) return "Squat + Bench (Volume 5s)";
  return "Squat + Bench (Top Triple + Back-Offs)";
}

function powerliftingWeaknessPrescription(phase) {
  if (phase === 1) {
    return [
      ["Serratus Anterior — Choose Any", 2, 12],
      ["Lower Traps — Choose Any", 2, 12],
      ["Biceps — Choose Any", 2, 10],
      ["Triceps — Choose Any", 2, 10],
      ["Core — Choose Any", 2, 15],
      ["Calves — Choose Any", 2, 15],
      ["Forearms — Choose Any", 2, 15],
      ["Cardio — Minutes", 1, 15]
    ];
  }
  if (phase === 2) {
    return [
      ["Serratus Anterior — Choose Any", 2, 15],
      ["Lower Traps — Choose Any", 2, 15],
      ["Biceps — Choose Any", 2, 12],
      ["Triceps — Choose Any", 2, 12],
      ["Core — Choose Any", 2, 18],
      ["Calves — Choose Any", 2, 18],
      ["Forearms — Choose Any", 2, 18],
      ["Cardio — Minutes", 1, 15]
    ];
  }
  return [
    ["Serratus Anterior — Choose Any", 3, 10],
    ["Lower Traps — Choose Any", 3, 10],
    ["Biceps — Choose Any", 3, 10],
    ["Triceps — Choose Any", 3, 10],
    ["Core — Choose Any", 2, 15],
    ["Calves — Choose Any", 2, 15],
    ["Forearms — Choose Any", 2, 15],
    ["Cardio — Minutes", 1, 15]
  ];
}

function powerliftingMainAccessories(exposure) {
  const lower = POWERLIFTING_LOWER_ACCESSORIES[(exposure - 1) % POWERLIFTING_LOWER_ACCESSORIES.length];
  const arm = exposure % 3 === 2 ? "Biceps — Choose Any" : "Triceps — Choose Any";
  return [
    assistance("Upper Back — Choose Any", 2, 0, 10),
    assistance(lower, 2, 0, 10),
    assistance(arm, 2, 0, 10),
    assistance("Cardio — Minutes", 1, 0, 15)
  ];
}

function powerliftingMainExercises(exposure, settings, maxes) {
  const increment = Number(settings.increment) || 5;
  const squatRef = POWERLIFTING_SQUAT_LOADS[exposure - 1];
  const benchRef = POWERLIFTING_BENCH_LOADS[exposure - 1];
  const squat = scalePowerliftingWeight(squatRef, maxes["Back Squat"], POWERLIFTING_REFERENCE_MAXES["Back Squat"], increment);
  const bench = scalePowerliftingWeight(benchRef, maxes["Bench Press"], POWERLIFTING_REFERENCE_MAXES["Bench Press"], increment);

  if (exposure <= 5) {
    return [
      assistance("Back Squat", 3, squat, 6),
      assistance("Bench Press", 4, bench, 6),
      ...powerliftingMainAccessories(exposure)
    ];
  }

  if (exposure <= 10) {
    return [
      assistance("Back Squat", 3, squat, 5),
      assistance("Bench Press", 4, bench, 5),
      ...powerliftingMainAccessories(exposure)
    ];
  }

  const backoffIndex = exposure - 11;
  const squatBackoff = scalePowerliftingWeight(
    POWERLIFTING_SQUAT_BACKOFFS[backoffIndex],
    maxes["Back Squat"],
    POWERLIFTING_REFERENCE_MAXES["Back Squat"],
    increment
  );
  const benchBackoff = scalePowerliftingWeight(
    POWERLIFTING_BENCH_BACKOFFS[backoffIndex],
    maxes["Bench Press"],
    POWERLIFTING_REFERENCE_MAXES["Bench Press"],
    increment
  );

  return [
    assistance("Back Squat — Top Set", 1, squat, 3),
    assistance("Back Squat — Back-Off", 2, squatBackoff, 5),
    assistance("Bench Press — Top Set", 1, bench, 3),
    assistance("Bench Press — Back-Off", 2, benchBackoff, 5),
    ...powerliftingMainAccessories(exposure)
  ];
}

export function generatePowerliftingTemplates(options = {}) {
  const settings = mergeSettings(options);
  const maxes = powerliftingMaxes(settings);
  const templates = [];

  for (let day = 1; day <= 30; day += 1) {
    const phase = powerliftingPhase(day);
    const isMainDay = day % 2 === 1;
    const exposure = Math.ceil(day / 2);
    const exercises = isMainDay
      ? powerliftingMainExercises(exposure, settings, maxes)
      : powerliftingWeaknessPrescription(phase).map(([name, sets, reps]) => assistance(name, sets, 0, reps));

    templates.push(template(
      `linear-30-day-day-${day}`,
      day,
      isMainDay
        ? `Day ${day} - ${powerliftingMainTitle(phase)}`
        : `Day ${day} - Weakness Targets (Phase ${phase})`,
      exercises,
      {
        program: POWERLIFTING_PROGRAM,
        sequenceDay: day,
        sessionType: isMainDay ? "Squat and Bench" : "Weakness Targets",
        ...(isMainDay ? { mainLiftExposure: exposure } : { weaknessExposure: exposure }),
        phase,
        progressionNote: isMainDay ? POWERLIFTING_MAIN_NOTE : POWERLIFTING_WEAKNESS_NOTES[phase],
        schedule: POWERLIFTING_SCHEDULE
      }
    ));
  }

  return templates;
}

export function buildPowerliftingProgramExport(options = {}) {
  const settings = mergeSettings(options);
  const templates = generatePowerliftingTemplates(settings);
  return {
    app: "Lifti",
    type: "program",
    program: POWERLIFTING_PROGRAM,
    name: POWERLIFTING_PROGRAM,
    description: POWERLIFTING_DESCRIPTION,
    exportedAt: new Date().toISOString(),
    settings: {
      increment: Number(settings.increment) || 5,
      unit: settings.unit || "lb",
      powerlifting: powerliftingMaxes(settings)
    },
    progressionRules: {
      mainLifts: [
        "Days 1–9: volume block using squat 3×6 and bench 4×6.",
        "Days 11–19: strength-volume block using squat 3×5 and bench 4×5.",
        "Days 21–29: one top triple followed by two back-off sets of five.",
        "Main-lift loads increase gradually across all 15 exposures.",
        "Keep 1–2 reps in reserve; no AMRAP sets.",
        "On a missed prescription, repeat that numbered session next time."
      ],
      accessories: [
        "Accessory entries are muscle targets rather than fixed exercises.",
        "Choose any available movement that trains the listed target.",
        "Use the same movement long enough to measure progress when practical.",
        "When all prescribed reps are clean, add the smallest available load next exposure.",
        "If load cannot increase, improve control, range of motion, or rep quality."
      ],
      rest: "No traditional rest days are included. Take rest days on demand, then continue with the next numbered template rather than matching the program to calendar dates.",
      cardio: "Complete 15 minutes each session at an easy-to-moderate sustainable effort."
    },
    phaseNotes: { ...POWERLIFTING_PHASE_NOTES },
    templates,
    days: templates
  };
}

export function progress531TrainingMaxes(trainingMaxes) {
  return {
    "Bench Press": Number(trainingMaxes["Bench Press"] || 0) + 5,
    Press: Number(trainingMaxes.Press || 0) + 5,
    Squat: Number(trainingMaxes.Squat || 0) + 10,
    Deadlift: Number(trainingMaxes.Deadlift || 0) + 10
  };
}

export function estimatedOneRepMax(weight, reps) {
  const w = Number(weight) || 0;
  const r = Number(reps) || 0;
  if (!w || !r) return 0;
  if (r === 1) return w;
  return Math.round(w * (1 + r / 30));
}

function completedSets(session) {
  return (session.exercises || []).flatMap((exercise) =>
    (exercise.sets || [])
      .filter((set) => set.completed && Number(set.actualWeight) > 0 && Number(set.actualReps) > 0)
      .map((set) => ({
        exercise: exercise.name,
        weight: Number(set.actualWeight),
        reps: Number(set.actualReps),
        e1rm: estimatedOneRepMax(set.actualWeight, set.actualReps)
      }))
  );
}

export function detectPRs(session, previousSessions = []) {
  const previous = previousSessions.filter((item) => item.status === "finished").flatMap(completedSets);
  const prs = [];

  completedSets(session).forEach((current) => {
    const sameExercise = previous.filter((item) => item.exercise === current.exercise);
    const bestWeight = sameExercise.reduce((best, item) => Math.max(best, item.weight), 0);
    const bestE1rm = sameExercise.reduce((best, item) => Math.max(best, item.e1rm), 0);
    const bestRepsAtWeight = sameExercise
      .filter((item) => item.weight === current.weight)
      .reduce((best, item) => Math.max(best, item.reps), 0);

    if (current.weight > bestWeight) {
      prs.push({ type: "Weight PR", exercise: current.exercise, weight: current.weight, reps: current.reps, previous: bestWeight });
    }
    if (current.reps > bestRepsAtWeight && bestRepsAtWeight > 0) {
      prs.push({ type: "Rep PR", exercise: current.exercise, weight: current.weight, reps: current.reps, previous: bestRepsAtWeight });
    }
    if (current.e1rm > bestE1rm) {
      prs.push({ type: "Estimated 1RM PR", exercise: current.exercise, weight: current.weight, reps: current.reps, value: current.e1rm, previous: bestE1rm });
    }
  });

  const seen = new Set();
  return prs.filter((pr) => {
    const key = `${pr.type}-${pr.exercise}-${pr.weight}-${pr.reps}-${pr.value || ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function defaultSeedData() {
  return {
    templates: generate531Templates(DEFAULT_SETTINGS),
    exerciseLibrary: DEFAULT_EXERCISES.map((name) => ({ name, createdAt: new Date().toISOString() })),
    settings: [{ key: "preferences", value: clone(DEFAULT_SETTINGS) }]
  };
}
