import {
  bulkPut,
  clearStore,
  exportAllData,
  getAll,
  getSetting,
  importAllData,
  put,
  remove,
  replaceStore,
  requestPersistentStorage,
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
import { fastingPreviewPayload, initUI, render, tickFastingClock } from "./ui.js";
import {
  activeBlock,
  applyStartedAt,
  buildNotificationPayload,
  buildNotifySnapshot,
  fastingNotificationOptions,
  interpolateMessage,
  listUpcomingFastingEvents,
  buildSnapshotNotifyContext,
  closeBlock,
  createBlock,
  DEFAULT_FASTING_PREFERENCES,
  formatWeightLabel,
  hoursForKind,
  isBlockComplete,
  latestRegisteredWeight,
  nextKind,
  normalizeHours,
  normalizeIntervalMinutes,
  normalizeLeadMinutes,
  normalizePreferences,
  notifyEventLabel,
  parseDatetimeLocalValue,
  pendingNotifyEvents,
  recoverActiveFast,
  resolveCycle,
  statusLabel
} from "./fasting.js";

export const FEATURES = {
  programGenerators: false
};

const VALID_VIEWS = ["workout", "bodyweight", "fasting", "history", "settings"];
const TOAST_MS = 2400;
const FASTING_TICK_MS = 1000;

const state = {
  activeView: initialView(),
  selectedDay: Number(localStorage.getItem("lifti:selectedDay")) || 1,
  templates: [],
  completions: [],
  sessions: [],
  bodyweight: [],
  runs: [],
  fastingBlocks: [],
  fasting: structuredClone(DEFAULT_FASTING_PREFERENCES),
  fastingStartedAtDraft: "",
  notifyPermission: typeof Notification === "undefined" ? "unsupported" : Notification.permission,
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
  storagePersistence: "unknown",
  loading: true,
  canInstall: false
};

let deferredInstallPrompt = null;
let toastTimer = null;
let fastingTickTimer = null;
let fastingNotifyLock = false;
let fastingCycleLock = false;
let fastingDataReady = false;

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
  if (!fastingDataReady) {
    state.loading = true;
    renderState();
  }

  state.templates = (await getAll("templates")).sort((a, b) => Number(a.day) - Number(b.day));
  state.completions = sortByDateDesc(await getAll("completions"), "completedAt");
  state.sessions = sortByDateDesc(await getAll("sessions"), "startedAt");
  state.bodyweight = sortByDateDesc(await getAll("bodyweight"), "date");
  state.runs = sortByDateDesc(await getAll("runs"), "startTime");
  state.fasting = normalizePreferences(
    await getSetting("fasting", structuredClone(DEFAULT_FASTING_PREFERENCES))
  );
  const rawBlocks = await getAll("fastingBlocks");
  const recovered = recoverActiveFast({
    blocks: rawBlocks,
    backup: await getSetting("fastingActiveBlock", null),
    draft: await getSetting("fastingStartedAtDraft", "") || state.fastingStartedAtDraft,
    preferences: state.fasting,
    now: Date.now(),
    id: uid("fast")
  });
  if (recovered.created) {
    await persistFastingBlocks(recovered.blocks);
    await setSetting("fastingStartedAtDraft", "");
    state.fastingStartedAtDraft = "";
  } else {
    state.fastingBlocks = sortByDateDesc(recovered.blocks, "startedAt");
    await setSetting("fastingActiveBlock", recovered.active);
  }
  state.notifyPermission = typeof Notification === "undefined" ? "unsupported" : Notification.permission;
  state.settings = await getSetting("preferences", structuredClone(DEFAULT_SETTINGS));

  const normalizedDay = normalizeSelectedDay(state.selectedDay, state.templates);
  if (normalizedDay !== state.selectedDay) {
    persistSelectedDay(normalizedDay);
  }

  state.loading = false;
  fastingDataReady = true;
}

async function persistFastingBlocks(blocks) {
  const next = Array.isArray(blocks) ? blocks : [];
  if (next.length) await bulkPut("fastingBlocks", next);
  state.fastingBlocks = sortByDateDesc(next, "startedAt");
  await setSetting("fastingActiveBlock", activeBlock(state.fastingBlocks));
}

async function persistActiveFast(block) {
  if (!block?.id) return;
  await put("fastingBlocks", clone(block));
  const index = state.fastingBlocks.findIndex((item) => item.id === block.id);
  if (index >= 0) state.fastingBlocks[index] = clone(block);
  else state.fastingBlocks = [clone(block), ...state.fastingBlocks];
  await setSetting("fastingActiveBlock", activeBlock(state.fastingBlocks));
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
    bodyweight: "bodyweight",
    fasting: "fastingBlocks"
  };
  const storeName = storeByType[type];
  if (!storeName) return;

  await remove(storeName, id);
  await loadData();
  await syncFastingNotifySnapshot();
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
  await syncFastingNotifySnapshot();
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
  await syncFastingNotifySnapshot();
  renderState();
}

async function deleteBodyweight(id) {
  if (!id) return;
  await remove("bodyweight", id);
  await loadData();
  await syncFastingNotifySnapshot();
  setToast("Bodyweight entry deleted");
  renderState();
}

async function replaceTemplates(templates, meta = {}) {
  // One transaction: a rejected write rolls back to the previous program
  // instead of leaving the store empty.
  await replaceStore("templates", templates);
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

function currentWeightLabel() {
  return formatWeightLabel(
    latestRegisteredWeight(state.bodyweight),
    state.settings?.unit || "lb"
  );
}

async function persistFastingPreferences(partial = {}, { renderAfter = true } = {}) {
  state.fasting = normalizePreferences({
    ...state.fasting,
    ...partial
  });
  await setSetting("fasting", clone(state.fasting));
  await syncFastingNotifySnapshot();
  await registerFastingPeriodicSync();
  if (renderAfter) renderState();
}

async function registerFastingPeriodicSync() {
  try {
    const registration = await navigator.serviceWorker?.ready;
    if (!registration?.periodicSync || !state.fasting.notifyEnabled) return;
    await registration.periodicSync.register("fasting-status", {
      minInterval: Math.max(5, Math.min(state.fasting.notifyIntervalMinutes, state.fasting.notifyLeadMinutes)) * 60 * 1000
    });
  } catch {
    // Periodic background sync is a backup; TimestampTrigger pings do the real work.
  }
}

async function getTriggeredNotifications(registration) {
  if (!registration?.getNotifications) return [];
  try {
    return await registration.getNotifications({ includeTriggered: true });
  } catch {
    return await registration.getNotifications();
  }
}

async function scheduleFastingTriggersFromPage(snapshot) {
  const registration = navigator.serviceWorker
    ? await navigator.serviceWorker.ready.catch(() => null)
    : null;
  if (!registration?.showNotification || typeof TimestampTrigger === "undefined") return false;
  if (!snapshot?.enabled) {
    const existing = await getTriggeredNotifications(registration);
    existing
      .filter((notification) => notification.data?.scheduled || String(notification.tag || "").startsWith("lifti-fasting-scheduled"))
      .forEach((notification) => notification.close());
    return false;
  }

  const existing = await getTriggeredNotifications(registration);
  existing
    .filter((notification) => notification.data?.scheduled || String(notification.tag || "").startsWith("lifti-fasting-scheduled"))
    .forEach((notification) => notification.close());

  const upcoming = listUpcomingFastingEvents(snapshot);
  for (const event of upcoming) {
    const slug = event.kind === "Reminder" ? "reminder" : event.kind === "Almost done" ? "ending" : "start";
    const options = fastingNotificationOptions({
      body: interpolateMessage(snapshot.messageTemplate, buildSnapshotNotifyContext(snapshot, event.at, event.kind)),
      tag: `lifti-fasting-scheduled-${slug}`
    }, { triggerAt: event.at });
    options.showTrigger = new TimestampTrigger(event.at);
    await registration.showNotification("Lifti", options).catch(() => {});
  }
  return upcoming.length > 0;
}

async function syncFastingNotifySnapshot() {
  const snapshot = buildNotifySnapshot({
    preferences: state.fasting,
    block: activeBlock(state.fastingBlocks),
    weightLabel: currentWeightLabel()
  });
  await setSetting("fastingNotifySnapshot", snapshot);
  await scheduleFastingTriggersFromPage(snapshot);
  const registration = navigator.serviceWorker
    ? await navigator.serviceWorker.ready.catch(() => null)
    : null;
  registration?.active?.postMessage({ type: "SYNC_FASTING_NOTIFY", snapshot });
}

function readFastingStartedAt(fallback = new Date().toISOString()) {
  const field = document.querySelector("[data-bind=\"fasting-started-at\"]");
  if (field?.value) return parseDatetimeLocalValue(field.value, fallback);
  if (state.fastingStartedAtDraft) {
    return parseDatetimeLocalValue(state.fastingStartedAtDraft, fallback);
  }
  return fallback;
}

async function startFastingBlock(kind, startedAtOverride) {
  const now = new Date().toISOString();
  const startedAt = startedAtOverride != null
    ? parseDatetimeLocalValue(startedAtOverride, now)
    : readFastingStartedAt(now);
  const hours = hoursForKind(state.fasting, kind);
  const current = activeBlock(state.fastingBlocks);
  if (current) {
    await persistActiveFast(closeBlock(current, now));
  }

  const block = applyStartedAt(createBlock({
    id: uid("fast"),
    kind,
    hours,
    startedAt,
    preferences: state.fasting
  }), startedAt, now);
  await persistActiveFast(block);
  state.fastingStartedAtDraft = "";
  await setSetting("fastingStartedAtDraft", "");
  await persistFastingPreferences({
    lastWarnedBlockId: "",
    lastStartedBlockId: "",
    lastRemindedAt: ""
  }, { renderAfter: false });
  await loadData();
  await maybeAdvanceFastingCycle();
  setToast(`${statusLabel(kind)} ${hours}h started`);
  renderState();
}

async function updateFastingStartedAt(value) {
  const current = activeBlock(state.fastingBlocks);
  if (!current) {
    state.fastingStartedAtDraft = String(value || "");
    await setSetting("fastingStartedAtDraft", state.fastingStartedAtDraft);
    tickFastingClock(state);
    return;
  }

  const next = applyStartedAt(current, parseDatetimeLocalValue(value, current.startedAt));
  if (next.startedAt === current.startedAt) {
    tickFastingClock(state);
    return;
  }
  current.startedAt = next.startedAt;
  state.fastingStartedAtDraft = "";
  tickFastingClock(state);

  await persistActiveFast(current);
  await persistFastingPreferences({
    lastWarnedBlockId: "",
    lastStartedBlockId: "",
    lastRemindedAt: ""
  }, { renderAfter: false });
  if (isBlockComplete(current, Date.now(), state.fasting)) {
    await maybeAdvanceFastingCycle();
    renderState();
  }
}

async function stopFastingBlock() {
  const current = activeBlock(state.fastingBlocks);
  if (!current) return;
  await persistActiveFast(closeBlock(current, new Date().toISOString()));
  state.fastingStartedAtDraft = "";
  await setSetting("fastingStartedAtDraft", "");
  await setSetting("fastingActiveBlock", null);
  await persistFastingPreferences({
    lastWarnedBlockId: "",
    lastStartedBlockId: current.id
  }, { renderAfter: false });
  await loadData();
  setToast("Cycle stopped");
  renderState();
}

async function switchFastingBlock() {
  const current = activeBlock(state.fastingBlocks);
  await startFastingBlock(nextKind(current?.kind), new Date().toISOString());
}

async function setFastingCycle(fastingHours, eatingHours) {
  const nextFasting = normalizeHours(fastingHours, state.fasting.fastingHours);
  const nextEating = normalizeHours(eatingHours, state.fasting.eatingHours);
  const current = activeBlock(state.fastingBlocks);
  if (current) {
    current.hours = current.kind === "eating" ? nextEating : nextFasting;
    await persistActiveFast(current);
  }
  await persistFastingPreferences({
    fastingHours: nextFasting,
    eatingHours: nextEating
  });
}

async function updateFastingSetting(field, value) {
  if (field === "fastingHours" || field === "eatingHours") {
    await setFastingCycle(
      field === "fastingHours" ? value : state.fasting.fastingHours,
      field === "eatingHours" ? value : state.fasting.eatingHours
    );
    return;
  }
  if (field === "notifyLeadMinutes") {
    await persistFastingPreferences({ notifyLeadMinutes: normalizeLeadMinutes(value) });
    return;
  }
  if (field === "notifyIntervalMinutes") {
    await persistFastingPreferences({ notifyIntervalMinutes: normalizeIntervalMinutes(value) });
    return;
  }
  if (field === "notifyMessage") {
    await persistFastingPreferences({ notifyMessage: value }, { renderAfter: false });
    tickFastingClock(state);
    return;
  }
  if (field === "notifyEnabled") {
    const enabled = Boolean(value);
    if (enabled) {
      const permission = await requestNotifyPermission();
      if (permission !== "granted") {
        await persistFastingPreferences({ notifyEnabled: false });
        setToast(permission === "unsupported" ? "Notifications unavailable" : "Notifications blocked");
        renderState();
        return;
      }
    }
    await persistFastingPreferences({ notifyEnabled: enabled });
  }
}

async function requestNotifyPermission() {
  if (typeof Notification === "undefined") {
    state.notifyPermission = "unsupported";
    return "unsupported";
  }
  if (Notification.permission === "granted") {
    state.notifyPermission = "granted";
    return "granted";
  }
  if (Notification.permission === "denied") {
    state.notifyPermission = "denied";
    return "denied";
  }
  const permission = await Notification.requestPermission();
  state.notifyPermission = permission;
  return permission;
}

async function enableFastingNotifications() {
  const permission = await requestNotifyPermission();
  if (permission !== "granted") {
    setToast(permission === "unsupported" ? "Notifications unavailable" : "Notifications blocked");
    renderState();
    return;
  }
  await persistFastingPreferences({ notifyEnabled: true });
  setToast("Period pings on");
  renderState();
}

async function dismissPriorFastingAlerts(registration, kindTag) {
  if (!registration?.getNotifications || !kindTag) return;
  const existing = await registration.getNotifications();
  existing
    .filter((notification) => {
      if (notification.showTrigger) return false;
      const tag = String(notification.tag || "");
      const dataTag = notification.data?.kindTag;
      return dataTag === kindTag || tag === kindTag || tag.startsWith(`${kindTag}-`);
    })
    .forEach((notification) => notification.close());
}

async function showFastingNotification(payload, { test = false } = {}) {
  if (typeof Notification === "undefined") return false;
  if (Notification.permission !== "granted") return false;

  const options = fastingNotificationOptions(payload, { test });
  const registration = navigator.serviceWorker
    ? await navigator.serviceWorker.ready.catch(() => null)
    : null;
  if (registration?.showNotification) {
    await dismissPriorFastingAlerts(registration, payload.tag || (test ? "lifti-fasting-test" : "lifti-fasting-status"));
    await registration.showNotification(payload.title || "Lifti", options);
    return true;
  }
  new Notification(payload.title || "Lifti", options);
  return true;
}

async function sendTestFastingNotification() {
  const permission = await requestNotifyPermission();
  if (permission !== "granted") {
    setToast(permission === "unsupported" ? "Notifications unavailable" : "Allow notifications first");
    renderState();
    return;
  }
  tickFastingClock(state);
  const payload = fastingPreviewPayload(state);
  const previewEl = document.getElementById("fasting-message-preview");
  if (previewEl?.textContent.trim()) payload.body = previewEl.textContent;
  await showFastingNotification(payload, { test: true });
  setToast("Test ping sent");
  renderState();
}

async function maybeAdvanceFastingCycle() {
  if (fastingCycleLock) return;
  const current = activeBlock(state.fastingBlocks);
  if (!current || !isBlockComplete(current, Date.now(), state.fasting)) return;

  fastingCycleLock = true;
  try {
    const result = resolveCycle(state.fastingBlocks, state.fasting, Date.now(), () => uid("fast"));
    await persistFastingBlocks(result.blocks);
    const started = [...result.events].reverse().find((event) => event.type === "started");
    if (started) {
      setToast(`${statusLabel(started.block.kind)} ${started.block.hours}h started`);
    }
    await persistFastingPreferences({ lastWarnedBlockId: "", lastRemindedAt: "" }, { renderAfter: false });
    renderState();
  } finally {
    fastingCycleLock = false;
  }
}

async function maybeSendFastingNotification() {
  if (fastingNotifyLock) return;
  const current = activeBlock(state.fastingBlocks);
  if (!current || !state.fasting.notifyEnabled) return;
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;

  const events = pendingNotifyEvents(current, state.fasting, Date.now());
  if (!events.length) return;

  fastingNotifyLock = true;
  try {
    const updates = {};
    for (const event of events) {
      const payload = buildNotificationPayload({
        preferences: state.fasting,
        block: current,
        weightLabel: currentWeightLabel(),
        event: notifyEventLabel(event)
      });
      const shown = await showFastingNotification(payload);
      if (!shown) continue;
      if (event === "started") updates.lastStartedBlockId = current.id;
      if (event === "ending") updates.lastWarnedBlockId = current.id;
      if (event === "reminder") updates.lastRemindedAt = new Date().toISOString();
    }
    if (Object.keys(updates).length) {
      await persistFastingPreferences(updates, { renderAfter: false });
    }
  } finally {
    fastingNotifyLock = false;
  }
}

function startFastingClocks() {
  if (fastingTickTimer) clearInterval(fastingTickTimer);
  fastingTickTimer = setInterval(() => {
    maybeAdvanceFastingCycle()
      .then(() => {
        tickFastingClock(state);
        return maybeSendFastingNotification();
      })
      .catch(() => {});
  }, FASTING_TICK_MS);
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
    startFastingBlock,
    stopFastingBlock,
    switchFastingBlock,
    updateFastingStartedAt,
    setFastingCycle,
    updateFastingSetting,
    enableFastingNotifications,
    sendTestFastingNotification,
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

  navigator.serviceWorker?.addEventListener("message", (event) => {
    if (event.data?.type === "OPEN_VIEW") {
      selectView(event.data.view);
    }
  });

  const armBackgroundPings = () => {
    syncFastingNotifySnapshot().catch(() => {});
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      armBackgroundPings();
      return;
    }
    state.notifyPermission = typeof Notification === "undefined" ? "unsupported" : Notification.permission;
    maybeAdvanceFastingCycle()
      .then(() => {
        tickFastingClock(state);
        return maybeSendFastingNotification();
      })
      .then(() => syncFastingNotifySnapshot())
      .catch(() => {});
  });
  window.addEventListener("pagehide", armBackgroundPings);
  window.addEventListener("freeze", armBackgroundPings);

  state.storagePersistence = await requestPersistentStorage();
  await seedDefaultsIfNeeded(defaultSeedData());
  await finalizeActiveSessions();
  await loadData();
  await maybeAdvanceFastingCycle();
  await syncFastingNotifySnapshot();
  startFastingClocks();

  renderState();
}

init().catch((error) => {
  document.getElementById("app").innerHTML = `<section class="card"><div class="section-kicker">Error</div><h2>Could not start Lifti</h2><p class="muted">${error.message}</p></section>`;
  console.error(error);
});
