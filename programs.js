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
  "Easy Run",
  "Mobility"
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
    "Bench Press": 225,
    "Strict Press": 135,
    "Conventional Deadlift": 365,
    "Sumo Deadlift": 315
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

const POWERLIFTING_PROGRAM = "6-Day Powerlifting";

const POWERLIFTING_WEEKS = {
  1: "Listed percentages",
  2: "Add 5 lb upper body / 10 lb lower body",
  3: "Push top sets harder, leaving 1-2 reps in reserve",
  4: "Deload"
};

const POWERLIFTING_DAYS = [
  {
    name: "Squat Volume + Bench Volume",
    exercises: [
      { name: "Back Squat", sets: 3, reps: 6, percent: 0.7, loadType: "lower" },
      { name: "Bench Press", sets: 4, reps: 5, percent: 0.75, loadType: "upper" },
      { name: "Paused Bench Press", maxKey: "Bench Press", sets: 2, reps: 6, percent: 0.7, loadType: "upper" },
      { name: "Romanian Deadlift", sets: 2, reps: 10 },
      { name: "Leg Press or Narrow-Stance Squat", sets: 2, reps: 15 },
      { name: "Triceps Pushdowns", sets: 2, reps: 15 },
      { name: "Abs", sets: 3, reps: 20 }
    ]
  },
  {
    name: "Bench Intensity + Chest/Triceps",
    exercises: [
      { name: "Back Squat", sets: 3, reps: 6, percent: 0.7, loadType: "lower" },
      { name: "Bench Press", sets: 3, reps: 3, percent: 0.85, loadType: "upper" },
      { name: "Bench Press Back-Off", maxKey: "Bench Press", sets: 2, reps: 12, percent: 0.75, loadType: "upper" },
      { name: "Flat DB Flyes or Pec Deck", sets: 2, reps: 15 },
      { name: "Weighted Dips", sets: 2, reps: 12 },
      { name: "Skull Crushers", sets: 2, reps: 12 },
      { name: "Triceps Extensions", sets: 2, reps: 15 }
    ]
  },
  {
    name: "Squat/Bench Heavy Practice + Lower Accessories",
    exercises: [
      { name: "Back Squat", sets: 3, reps: 5, percent: 0.75, loadType: "lower" },
      { name: "Bench Press", sets: 3, reps: 2, percent: 0.9, loadType: "upper" },
      { name: "Back Squat Back-Off", maxKey: "Back Squat", sets: 3, reps: 10, percent: 0.65, loadType: "lower" },
      { name: "Sumo Deadlift", sets: 2, reps: 15 },
      { name: "Weighted Lunges", sets: 3, reps: 10 },
      { name: "Hamstring Curls", sets: 2, reps: 10 },
      { name: "Glute Ham Raises", sets: 2, reps: 15 }
    ]
  },
  {
    name: "Pull Day / Upper Back",
    exercises: [
      { name: "Pull-Ups", sets: 3, reps: 12 },
      { name: "Wide-Grip Lat Pulldowns", sets: 3, reps: 15 },
      { name: "Barbell Row", sets: 2, reps: 15 },
      { name: "Dumbbell Side Raises", sets: 2, reps: 15 },
      { name: "Barbell Curls", sets: 2, reps: 12 },
      { name: "Barbell Shrugs", sets: 2, reps: 15 },
      { name: "Face Pulls", sets: 2, reps: 20 }
    ]
  },
  {
    name: "Squat Intensity + Posterior Chain",
    exercises: [
      { name: "Back Squat", sets: 3, reps: 4, percent: 0.8, loadType: "lower" },
      { name: "Strict Press", sets: 3, reps: 5, fixedWeight: true, loadType: "upper" },
      { name: "Glute Ham Raises", sets: 2, reps: 15 },
      { name: "Good Mornings", sets: 2, reps: 15 },
      { name: "Barbell Hip Extensions / Hip Thrusts", sets: 2, reps: 10 },
      { name: "Single-Leg RDLs", sets: 2, reps: 15 },
      { name: "Plank or Weighted Abs", sets: 3, reps: 0 }
    ]
  },
  {
    name: "Heavy Squat + Deadlift Singles",
    exercises: [
      { name: "Back Squat", sets: 4, reps: 3, percent: 0.85, loadType: "lower" },
      { name: "Conventional Deadlift", sets: 2, reps: 1, percent: 0.9, loadType: "lower" },
      { name: "Sumo Deadlift", sets: 2, reps: 1, percent: 0.85, loadType: "lower" },
      { name: "Hamstring Curls", sets: 2, reps: 10 },
      { name: "Barbell Curls", sets: 2, reps: 12 },
      { name: "Dumbbell Hammer Curls", sets: 2, reps: 12 },
      { name: "Optional Back-Off Deadlift", maxKey: "Conventional Deadlift", sets: 2, reps: 5, percent: 0.7, loadType: "lower" }
    ]
  }
];

function powerliftingMaxes(settings) {
  const p = settings.powerlifting || {};
  return {
    "Back Squat": Number(p["Back Squat"] ?? p.Squat ?? settings.trainingMaxes.Squat) || 0,
    "Bench Press": Number(p["Bench Press"] ?? settings.trainingMaxes["Bench Press"]) || 0,
    "Strict Press": Number(p["Strict Press"] ?? p.Press ?? settings.trainingMaxes.Press) || 0,
    "Conventional Deadlift": Number(p["Conventional Deadlift"] ?? p.Deadlift ?? settings.trainingMaxes.Deadlift) || 0,
    "Sumo Deadlift": Number(p["Sumo Deadlift"] ?? p.Deadlift ?? settings.trainingMaxes.Deadlift) || 0
  };
}

function powerliftingSetCount(exercise, week) {
  if (week !== 4 || exercise.percent) return exercise.sets;
  return Math.max(1, Math.ceil(Number(exercise.sets || 1) / 2));
}

function powerliftingTargetWeight(exercise, week, settings, maxes) {
  const max = maxes[exercise.maxKey || exercise.name] || 0;
  if (!exercise.percent && !exercise.fixedWeight) return 0;
  const deloadFactor = week === 4 ? 0.75 : 1;
  const weeklyAdd = (week === 2 || week === 3) ? (exercise.loadType === "upper" ? 5 : 10) : 0;
  const baseWeight = exercise.percent ? max * exercise.percent : max;
  return roundWeight((baseWeight * deloadFactor) + weeklyAdd, settings.increment);
}

function powerliftingExercise(exercise, week, settings, maxes) {
  const sets = powerliftingSetCount(exercise, week);
  const targetWeight = powerliftingTargetWeight(exercise, week, settings, maxes);
  return {
    name: exercise.name,
    sets: Array.from({ length: sets }, (_, index) => makeSet(
      targetWeight,
      exercise.reps,
      week === 3 && Boolean(exercise.percent) && index === sets - 1
    ))
  };
}

export function generatePowerliftingTemplates(options = {}) {
  const settings = mergeSettings(options);
  const maxes = powerliftingMaxes(settings);
  const templates = [];

  [1, 2, 3, 4].forEach((week) => {
    POWERLIFTING_DAYS.forEach((day, dayIndex) => {
      const programDay = dayIndex + 1;
      templates.push(template(
        `powerlifting-week-${week}-day-${programDay}`,
        ((week - 1) * POWERLIFTING_DAYS.length) + programDay,
        `W${week}D${programDay} - ${day.name}`,
        day.exercises.map((exercise) => powerliftingExercise(exercise, week, settings, maxes)),
        {
          program: POWERLIFTING_PROGRAM,
          week,
          programDay,
          weekNote: POWERLIFTING_WEEKS[week],
          schedule: "4 weeks, 6 lifting days per week"
        }
      ));
    });
  });

  return templates;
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
