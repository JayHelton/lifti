import {
  bulkPut,
  clearStore,
  exportAllData,
  getAll,
  getSetting,
  importAllData,
  put,
  remove,
  seedDefaultsIfNeeded,
  setSetting,
  STORES
} from "./db.js";
import {
  addCompletion,
  buildCompletionRecord,
  isExerciseCompleted,
  makeCompletionId,
  normalizeSelectedDay,
  removeCompletion,
  stableDayId,
  stableExerciseId,
  stableProgramId,
  stableProgramName
} from "./completions.js";
import { buildActiveProgramExport, validateProgramData } from "./program-io.js";
import { DEFAULT_SETTINGS, defaultSeedData } from "./programs.js";
import { initUI, render } from "./ui.js";

export const FEATURES = {
  programGenerators: false
};

const VALID_VIEWS = ["workout", "bodyweight", "history", "settings"];
const TOAST_MS = 2400;

const state = {
  activeView: initialView(),
  selectedDay: Number(localStorage.getItem("lifti:selectedDay")) || 1,
  templates: [],
  completions: [],
  sessions: [],
  bodyweight: [],
  runs: [],
  settings: structuredClone(DEFAULT_SETTINGS),
  historyFilters: {
    query: "",
    activityType: "all",
    exercise: "",
    programDay: "",
    dateFrom: "",
    dateTo: "",
    sort: "newest"
  },
  toast: "",
  importError: "",
  exportMessage: "",
  persistenceError: "",
  loading: true,
  canInstall: false
};

let deferredInstallPrompt = null;
let toastTimer = null;

function initialView() {
  const fromHash = window.location.hash.replace("#", "");
  if (VALID_VIEWS.includes(fromHash)) return fromHash;
  const saved = localStorage.getItem("lifti:activeView");
  if (VALID_VIEWS.includes(saved)) return saved;
  return "workout";
}

function clone(value) {
  return structuredClone(value);
}

function uid(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function parseNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function sortByDateDesc(items, field) {
  return [...items].sort((a, b) => String(b[field] || "").localeCompare(String(a[field] || "")));
}

function selectedTemplate() {
  return state.templates.find((template) => Number(template.day) === Number(state.selectedDay));
}

function sortedDayNumbers() {
  return [...new Set(
    state.templates
      .map((template) => Number(template.day))
      .filter((day) => Number.isFinite(day))
  )].sort((a, b) => a - b);
}

function sessionDuration(session) {
  const start = new Date(session.startedAt).getTime();
  const end = session.endedAt ? new Date(session.endedAt).getTime() : Date.now();
  return Math.max(0, Math.round((end - start) / 1000));
}

function setToast(message) {
  state.toast = message;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    state.toast = "";
    renderState();
  }, TOAST_MS);
}

function persistSelectedDay(day) {
  state.selectedDay = Number(day);
  localStorage.setItem("lifti:selectedDay", String(state.selectedDay));
}

function renderState() {
  render(state);
}

async function finalizeActiveSessions() {
  const sessions = await getAll("sessions");
  const activeSessions = sessions.filter((session) => session.status === "active");
  if (!activeSessions.length) return;

  for (const session of activeSessions) {
    const finished = clone(session);
    finished.status = "finished";
    finished.endedAt = finished.endedAt || new Date().toISOString();
    finished.durationSeconds = sessionDuration(finished);
    await put("sessions", finished);
  }
}

async function loadData() {
  state.loading = true;
  renderState();

  state.templates = (await getAll("templates")).sort((a, b) => Number(a.day) - Number(b.day));
  state.completions = sortByDateDesc(await getAll("completions"), "completedAt");
  state.sessions = sortByDateDesc(await getAll("sessions"), "startedAt");
  state.bodyweight = sortByDateDesc(await getAll("bodyweight"), "date");
  state.runs = sortByDateDesc(await getAll("runs"), "startTime");
  state.settings = await getSetting("preferences", structuredClone(DEFAULT_SETTINGS));

  const normalizedDay = normalizeSelectedDay(state.selectedDay, state.templates);
  if (normalizedDay !== state.selectedDay) {
    persistSelectedDay(normalizedDay);
  }

  state.loading = false;
}

async function persistCompletion(record) {
  try {
    await put("completions", record);
    state.persistenceError = "";
  } catch (error) {
    state.persistenceError = error.message || "Could not save completion.";
    throw error;
  }
}

async function deleteCompletion(id) {
  try {
    await remove("completions", id);
    state.persistenceError = "";
  } catch (error) {
    state.persistenceError = error.message || "Could not remove completion.";
    throw error;
  }
}

function completionContextForExercise(exerciseId) {
  const template = selectedTemplate();
  if (!template) return null;

  const programId = stableProgramId(state.settings, state.templates);
  const programName = stableProgramName(state.settings, state.templates);
  const programDayId = stableDayId(template, template.day);
  const exerciseIndex = (template.exercises || []).findIndex((exercise, index) =>
    stableExerciseId(programDayId, index) === exerciseId
  );
  if (exerciseIndex < 0) return null;

  const exercise = template.exercises[exerciseIndex];
  const completionId = makeCompletionId(programId, programDayId, exerciseId);
  return {
    programId,
    programName,
    day: template,
    exercise,
    exerciseIndex,
    completionId
  };
}

async function selectView(view) {
  const nextView = VALID_VIEWS.includes(view) ? view : "workout";
  state.activeView = nextView;
  localStorage.setItem("lifti:activeView", nextView);
  if (window.location.hash !== `#${nextView}`) {
    window.history.replaceState(null, "", `#${nextView}`);
  }
  renderState();
}

function previousDay() {
  const days = sortedDayNumbers();
  const currentIndex = days.indexOf(Number(state.selectedDay));
  if (currentIndex <= 0) return;
  persistSelectedDay(days[currentIndex - 1]);
  renderState();
}

function nextDay() {
  const days = sortedDayNumbers();
  const currentIndex = days.indexOf(Number(state.selectedDay));
  if (currentIndex < 0 || currentIndex >= days.length - 1) return;
  persistSelectedDay(days[currentIndex + 1]);
  renderState();
}

async function toggleExerciseCompletion(exerciseId) {
  const context = completionContextForExercise(exerciseId);
  if (!context) return;

  const { completionId, programId, programName, day, exercise, exerciseIndex } = context;
  const alreadyCompleted = isExerciseCompleted(state.completions, completionId);

  if (alreadyCompleted) {
    state.completions = removeCompletion(state.completions, completionId);
    await deleteCompletion(completionId);
    setToast("Completion removed");
  } else {
    const record = buildCompletionRecord({
      programId,
      programName,
      day,
      exercise,
      exerciseIndex
    });
    state.completions = addCompletion(state.completions, record);
    await persistCompletion(record);
    setToast("Added to history");
  }

  renderState();
}

function setHistoryFilter(partial) {
  state.historyFilters = {
    ...state.historyFilters,
    ...partial
  };
  renderState();
}

function clearHistoryFilters() {
  state.historyFilters = {
    query: "",
    activityType: "all",
    exercise: "",
    programDay: "",
    dateFrom: "",
    dateTo: "",
    sort: "newest"
  };
  renderState();
}

async function deleteHistoryItem(type, id) {
  if (!id) return;

  const storeByType = {
    completion: "completions",
    workout: "sessions",
    run: "runs",
    bodyweight: "bodyweight"
  };
  const storeName = storeByType[type];
  if (!storeName) return;

  await remove(storeName, id);
  await loadData();
  renderState();
}

async function addBodyweight(date, weight) {
  const parsed = parseNumber(weight);
  if (!parsed) {
    setToast("Enter a valid weight");
    renderState();
    return;
  }
  await put("bodyweight", {
    id: uid("bw"),
    date: date || new Date().toISOString().slice(0, 10),
    weight: parsed,
    createdAt: new Date().toISOString()
  });
  await loadData();
  setToast("Bodyweight saved");
  renderState();
}

async function updateBodyweight(id, field, value) {
  const record = state.bodyweight.find((item) => item.id === id);
  if (!record) return;
  if (field === "date") record.date = value;
  if (field === "weight") {
    const parsed = parseNumber(value, record.weight);
    if (!parsed) return;
    record.weight = parsed;
  }
  await put("bodyweight", clone(record));
  await loadData();
  renderState();
}

async function deleteBodyweight(id) {
  if (!id) return;
  await remove("bodyweight", id);
  await loadData();
  setToast("Bodyweight entry deleted");
  renderState();
}

async function replaceTemplates(templates, meta = {}) {
  await clearStore("templates");
  await bulkPut("templates", templates);
  const nextSettings = {
    ...clone(state.settings),
    programImportedAt: new Date().toISOString()
  };
  const programName = meta.programName || meta.program || meta.name;
  if (programName) {
    nextSettings.program = programName;
    nextSettings.programName = programName;
  }
  if (meta.description != null) {
    nextSettings.programDescription = meta.description;
    nextSettings.description = meta.description;
  }
  if (meta.settings && typeof meta.settings === "object") {
    if (meta.settings.increment != null) nextSettings.increment = meta.settings.increment;
    if (meta.settings.unit) nextSettings.unit = meta.settings.unit;
    if (meta.settings.powerlifting) {
      nextSettings.powerlifting = {
        ...nextSettings.powerlifting,
        ...meta.settings.powerlifting
      };
    }
  }
  await setSetting("preferences", nextSettings);
  state.settings = nextSettings;
  state.templates = [...templates].sort((a, b) => Number(a.day) - Number(b.day));
  persistSelectedDay(1);
}

async function replaceProgram(file) {
  if (!file) return;
  if (state.templates.length > 0) {
    const confirmed = confirm(
      "Replace the active program? Selected day will reset to Day 1. History is kept."
    );
    if (!confirmed) return;
  }
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const program = validateProgramData(parsed);
    await replaceTemplates(program.days, {
      program: program.program,
      name: program.name,
      description: program.description,
      settings: program.settings
    });
    state.importError = "";
    setToast(`Imported ${program.name}`);
  } catch (error) {
    state.importError = error.message || "Program import failed.";
  }
  await loadData();
  renderState();
}

function downloadJson(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return link.download;
}

async function exportActiveProgram() {
  const payload = buildActiveProgramExport(state.templates, state.settings);
  const filename = downloadJson(
    `lifti-program-${new Date().toISOString().slice(0, 10)}.json`,
    payload
  );
  state.exportMessage = `Exported ${filename}`;
  renderState();
}

async function exportBackup() {
  const backup = await exportAllData();
  const filename = downloadJson(
    `lifti-backup-${new Date().toISOString().slice(0, 10)}.json`,
    backup
  );
  state.exportMessage = `Exported ${filename}`;
  renderState();
}

async function importBackup(file) {
  if (!file) return;
  try {
    const text = await file.text();
    await importAllData(JSON.parse(text));
    state.importError = "";
    setToast("Backup imported");
    await loadData();
  } catch (error) {
    state.importError = error.message || "Import failed";
  }
  renderState();
}

async function clearLocalData() {
  for (const storeName of STORES) {
    await clearStore(storeName);
  }
  localStorage.removeItem("lifti:selectedDay");
  localStorage.removeItem("lifti:activeView");
  state.selectedDay = 1;
  state.activeView = "workout";
  state.importError = "";
  state.exportMessage = "";
  state.persistenceError = "";
  await loadData();
  setToast("Local data cleared");
  renderState();
}

function promptInstall() {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  deferredInstallPrompt.userChoice.catch(() => {}).finally(() => {
    deferredInstallPrompt = null;
    state.canInstall = false;
    renderState();
  });
}

function setupInstallPrompt() {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    state.canInstall = true;
    renderState();
  });
}

async function init() {
  initUI({
    selectView,
    previousDay,
    nextDay,
    toggleExerciseCompletion,
    setHistoryFilter,
    clearHistoryFilters,
    deleteHistoryItem,
    addBodyweight,
    updateBodyweight,
    deleteBodyweight,
    replaceProgram,
    exportActiveProgram,
    exportBackup,
    importBackup,
    clearLocalData,
    promptInstall
  });

  setupInstallPrompt();

  window.addEventListener("hashchange", () => {
    const view = window.location.hash.replace("#", "");
    if (VALID_VIEWS.includes(view) && view !== state.activeView) {
      state.activeView = view;
      localStorage.setItem("lifti:activeView", view);
      renderState();
    }
  });

  await seedDefaultsIfNeeded(defaultSeedData());
  await finalizeActiveSessions();
  await loadData();

  renderState();
}

init().catch((error) => {
  document.getElementById("app").innerHTML = `<section class="card"><div class="section-kicker">Error</div><h2>Could not start Lifti</h2><p class="muted">${error.message}</p></section>`;
  console.error(error);
});
