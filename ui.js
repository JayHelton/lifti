import {
  stableDayId,
  stableExerciseId,
  formatPrescription as formatPrescriptionCanonical
} from "./completions.js";
import { formatTrend, sortBodyweightAscending, weightTrend } from "./bodyweight.js";
import {
  CYCLE_PRESETS,
  MIN_NOTIFY_INTERVAL_MINUTES,
  MIN_NOTIFY_LEAD_MINUTES,
  NOTIFY_TOKENS,
  activeBlock,
  blockDurationSeconds,
  buildPreviewNotificationPayload,
  elapsedMs,
  formatElapsed,
  formatElapsedClock,
  hoursForKind,
  formatWeightLabel,
  latestRegisteredWeight,
  nextKind,
  parseDatetimeLocalValue,
  remainingMs,
  statusLabel,
  toDatetimeLocalValue
} from "./fasting.js";

let actions = {};
let root;
let bottomNav;
let installButton;
let overlayLayer;
let keydownHandler = null;
let lastActiveView = null;
let lastSelectedDay = null;

const VIEWS = [
  { id: "workout", label: "Workout", icon: iconWorkout },
  { id: "bodyweight", label: "Weight", icon: iconBodyweight },
  { id: "fasting", label: "Fast", icon: iconFasting },
  { id: "history", label: "History", icon: iconHistory },
  { id: "settings", label: "Settings", icon: iconSettings }
];

const ACTIVITY_TYPES = [
  { id: "all", label: "All" },
  { id: "completions", label: "Exercises" },
  { id: "workouts", label: "Workouts" },
  { id: "runs", label: "Runs" },
  { id: "bodyweight", label: "Weight" },
  { id: "fasting", label: "Fast" }
];

const APP_VERSION = "3.1";
const FASTING_LEAD_PRESETS = [10, 15, 30, 60];
const FASTING_REMINDER_PRESETS = [5, 10, 15, 30, 60];

export function initUI(nextActions) {
  actions = nextActions || {};
  root = document.getElementById("app");
  bottomNav = document.getElementById("bottom-nav");
  installButton = document.getElementById("install-button");
  overlayLayer = document.getElementById("overlay-layer");

  bottomNav.addEventListener("click", (event) => {
    const button = event.target.closest("[data-view]");
    if (!button) return;
    actions.selectView?.(button.dataset.view);
  });

  if (installButton) {
    installButton.addEventListener("click", () => actions.promptInstall?.());
  }

  root.addEventListener("click", handleClick);
  root.addEventListener("submit", handleSubmit);
  root.addEventListener("change", handleChange);
  root.addEventListener("input", handleInput);

  keydownHandler = (event) => {
    if (lastActiveView !== "workout") return;
    if (isTypingTarget(event.target)) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      actions.previousDay?.();
    }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      actions.nextDay?.();
    }
  };
  document.addEventListener("keydown", keydownHandler);
}

export function render(state = {}) {
  const activeView = normalizeView(state.activeView);
  const movedScreen = activeView !== lastActiveView || state.selectedDay !== lastSelectedDay;
  lastActiveView = activeView;
  lastSelectedDay = state.selectedDay;

  renderBottomNav(activeView);
  syncInstallButton(state);
  syncHeaderProgram(state);
  syncHeaderHeight();
  renderOverlays(state);

  if (state.loading) {
    root.innerHTML = renderLoading();
    return;
  }

  let screen = "";
  if (activeView === "workout") screen = renderWorkoutScreen(state);
  if (activeView === "bodyweight") screen = renderBodyweightScreen(state);
  if (activeView === "fasting") screen = renderFastingScreen(state);
  if (activeView === "history") screen = renderHistoryScreen(state);
  if (activeView === "settings") screen = renderSettingsScreen(state);

  root.innerHTML = screen;

  if (activeView === "fasting") {
    const field = root.querySelector("[data-bind=\"fasting-started-at\"]");
    const current = activeBlock(state.fastingBlocks);
    if (field && current && document.activeElement !== field) {
      field.value = toDatetimeLocalValue(current.startedAt);
    }
    tickFastingClock(state);
  }

  if (movedScreen) scrollScreenToTop();

  if (activeView === "bodyweight") {
    drawBodyweightChart(state.bodyweight || []);
  }
}

/* The console shell scrolls its own screen element; on phones the page scrolls. */
function scrollScreenToTop() {
  const lcd = document.querySelector(".gb-screen");
  if (lcd) lcd.scrollTop = 0;
  window.scrollTo(0, 0);
}

function normalizeView(view) {
  return VIEWS.some((item) => item.id === view) ? view : "workout";
}

function syncInstallButton(state) {
  if (!installButton) return;
  const show = Boolean(state.canInstall);
  installButton.hidden = !show;
}

function syncHeaderProgram(state) {
  const el = document.getElementById("header-program");
  if (!el) return;
  const settings = state.settings || {};
  const templates = Array.isArray(state.templates) ? state.templates : [];
  const metaProgram = templates.find((template) => template?.programMeta?.program)?.programMeta?.program;
  const name = templates.length ? settings.programName || settings.program || metaProgram || "" : "";
  el.textContent = name;
  el.hidden = !name;
}

function syncHeaderHeight() {
  const header = document.querySelector(".app-header");
  if (!header) return;
  document.documentElement.style.setProperty("--header-h", `${header.offsetHeight}px`);
}

function renderLoading() {
  return `<section class="screen" aria-busy="true"><p class="loading-text">Loading</p></section>`;
}

function renderOverlays(state) {
  if (!overlayLayer) return;
  overlayLayer.innerHTML = `${renderToast(state)}${renderGlobalAlerts(state)}`;
}

function renderToast(state) {
  if (!state.toast) return "";
  return `<div class="toast-region" role="status" aria-live="polite" aria-atomic="true">${escapeHtml(state.toast)}</div>`;
}

function renderGlobalAlerts(state) {
  if (!state.persistenceError) return "";
  return `<div class="banner banner-danger" role="alert">${escapeHtml(state.persistenceError)}</div>`;
}

function renderBottomNav(activeView) {
  bottomNav.innerHTML = VIEWS.map((view) => {
    const active = view.id === activeView ? " active" : "";
    return `<button class="nav-item${active}" type="button" data-view="${view.id}" aria-current="${view.id === activeView ? "page" : "false"}">
      <span class="nav-icon" aria-hidden="true">${view.icon()}</span>
      <span class="nav-label">${view.label}</span>
    </button>`;
  }).join("");
}

function handleClick(event) {
  const button = event.target.closest("[data-action]");
  if (!button || button.disabled) return;
  const { action } = button.dataset;

  if (action === "previous-day") actions.previousDay?.();
  if (action === "next-day") actions.nextDay?.();
  if (action === "clear-filters") actions.clearHistoryFilters?.();
  if (action === "toggle-filters") toggleFilterPanel(button);
  if (action === "delete-history") {
    const label = button.dataset.type || "item";
    if (confirm(`Delete this ${label.toLowerCase()} from history?`)) {
      actions.deleteHistoryItem?.(button.dataset.type, button.dataset.id);
    }
  }
  if (action === "export-program") actions.exportActiveProgram?.();
  if (action === "export-backup") actions.exportBackup?.();
  if (action === "import-program-trigger") root.querySelector("#import-program-file")?.click();
  if (action === "import-backup-trigger") root.querySelector("#import-backup-file")?.click();
  if (action === "clear-data" && confirm("Clear all local Lifti data? This cannot be undone.")) {
    actions.clearLocalData?.();
  }
  if (action === "prompt-install") actions.promptInstall?.();
  if (action === "import-program-cta") root.querySelector("#import-program-file")?.click();
  if (action === "set-activity-type") actions.setHistoryFilter?.({ activityType: button.dataset.activityType });
  if (action === "delete-bodyweight" && confirm("Delete this bodyweight entry?")) {
    actions.deleteBodyweight?.(button.dataset.id);
  }
  if (action === "start-fasting") actions.startFastingBlock?.(button.dataset.kind);
  if (action === "stop-fasting") actions.stopFastingBlock?.();
  if (action === "switch-fasting") actions.switchFastingBlock?.();
  if (action === "enable-fasting-notify") actions.enableFastingNotifications?.();
  if (action === "test-fasting-notify") actions.sendTestFastingNotification?.();
  if (action === "set-fasting-cycle") {
    actions.setFastingCycle?.(button.dataset.fastingHours, button.dataset.eatingHours);
  }
  if (action === "set-fasting-lead") {
    actions.updateFastingSetting?.("notifyLeadMinutes", button.dataset.minutes);
  }
  if (action === "set-fasting-interval") {
    actions.updateFastingSetting?.("notifyIntervalMinutes", button.dataset.minutes);
  }
}

function handleSubmit(event) {
  const form = event.target.closest("form[data-action]");
  if (!form) return;
  event.preventDefault();
  const data = Object.fromEntries(new FormData(form).entries());
  const action = form.dataset.action;

  if (action === "add-bodyweight") {
    actions.addBodyweight?.(data.date, data.weight);
    form.reset();
    const dateInput = form.querySelector('input[name="date"]');
    if (dateInput) dateInput.value = new Date().toISOString().slice(0, 10);
  }
}

function toggleFilterPanel(button) {
  const panel = root.querySelector("#history-filters-panel");
  if (!panel) return;
  const open = panel.hidden;
  panel.hidden = !open;
  button.setAttribute("aria-expanded", String(open));
}

function handleChange(event) {
  const input = event.target;
  const bind = input.dataset.bind;
  const action = input.dataset.action;

  if (action === "toggle-exercise") {
    actions.toggleExerciseCompletion?.(input.dataset.exerciseId);
    return;
  }

  if (!bind) return;

  if (bind === "history-filter") {
    actions.setHistoryFilter?.({ [input.name]: input.type === "checkbox" ? input.checked : input.value });
  }
  if (bind === "import-program") {
    if (input.files?.[0]) actions.replaceProgram?.(input.files[0]);
    input.value = "";
  }
  if (bind === "import-backup") {
    if (input.files?.[0] && confirm("Importing a backup may overwrite local data. Continue?")) {
      actions.importBackup?.(input.files[0]);
    }
    input.value = "";
  }
  if (bind === "bodyweight") {
    actions.updateBodyweight?.(input.dataset.id, input.dataset.field, input.value);
  }
  if (bind === "fasting-setting") {
    const value = input.type === "checkbox" ? input.checked : input.value;
    actions.updateFastingSetting?.(input.name, value);
  }
  if (bind === "fasting-started-at") {
    actions.updateFastingStartedAt?.(input.value);
  }
}

function handleInput(event) {
  const input = event.target;
  if (input.dataset.bind === "history-filter" && input.name === "query") {
    actions.setHistoryFilter?.({ query: input.value });
    return;
  }
  if (input.dataset.bind === "fasting-setting" && input.name === "notifyMessage") {
    actions.updateFastingSetting?.("notifyMessage", input.value);
  }
  if (input.dataset.bind === "fasting-started-at") {
    actions.updateFastingStartedAt?.(input.value);
  }
}

export function renderWorkoutScreen(state) {
  const templates = Array.isArray(state.templates) ? state.templates : [];
  const sorted = sortTemplates(templates);

  if (!sorted.length) {
    return `<section class="screen workout-screen">
      <div class="empty-state">
        ${mascot("empty-mascot")}
        <h2 class="empty-title">Insert program</h2>
        <p class="empty-text">Load a training program to start checking off exercises day by day.</p>
        <button class="btn btn-primary" type="button" data-action="import-program-cta">Import Program</button>
        <input class="sr-only" id="import-program-file" type="file" accept="application/json,.json" data-bind="import-program">
      </div>
    </section>`;
  }

  const selectedDay = resolveSelectedDay(state, sorted);
  const dayIndex = sorted.findIndex((item) => Number(item.day) === selectedDay);
  const template = sorted[dayIndex] ?? sorted[0];

  if (!template) {
    return `<section class="screen workout-screen"><div class="empty-state"><p class="empty-text">No training days found.</p></div></section>`;
  }

  const exercises = Array.isArray(template.exercises) ? template.exercises : [];
  const completions = Array.isArray(state.completions) ? state.completions : [];
  const completedIds = completedExerciseIds(completions, template);

  const cleared = exercises.length > 0 && completedIds.size >= exercises.length;

  return `<section class="screen workout-screen">
    ${renderDaySelector(state, sorted, selectedDay)}
    ${renderDaySummary(template, exercises, completedIds, state)}
    ${cleared ? renderClearedPanel() : ""}
    ${exercises.length
      ? renderExerciseChecklist(template, exercises, completedIds)
      : `<div class="empty-state compact"><p class="empty-text">No exercises for this day.</p></div>`}
  </section>`;
}

function renderClearedPanel() {
  return `<div class="cleared-panel" role="status">
    ${mascot("cleared-mascot")}
    <div>
      <p class="cleared-title">Day cleared!</p>
      <p class="cleared-text">Every exercise checked off. Good lift.</p>
    </div>
  </div>`;
}

export function renderDaySelector(state, templates, selectedDay) {
  const days = templates ?? sortTemplates(state.templates || []);
  const total = days.length;
  const currentIndex = Math.max(0, days.findIndex((item) => Number(item.day) === Number(selectedDay)));
  const current = days[currentIndex] || days[0];
  const atFirst = currentIndex <= 0;
  const atLast = currentIndex >= total - 1;
  const progress = total > 1 ? ((currentIndex + 1) / total) * 100 : 100;

  return `<div class="day-selector" role="navigation" aria-label="Training day">
    <div class="day-selector-row">
      <button class="day-nav-btn" type="button" data-action="previous-day" aria-label="Previous day"${atFirst ? " disabled" : ""}>
        <span aria-hidden="true">${iconChevronLeft()}</span>
        <span class="day-nav-text">Previous</span>
      </button>
      <div class="day-selector-center">
        <div class="day-count">Day ${currentIndex + 1} of ${total}</div>
        <div class="day-name">${escapeHtml(current?.name || `Day ${current?.day || ""}`)}</div>
      </div>
      <button class="day-nav-btn" type="button" data-action="next-day" aria-label="Next day"${atLast ? " disabled" : ""}>
        <span class="day-nav-text">Next</span>
        <span aria-hidden="true">${iconChevronRight()}</span>
      </button>
    </div>
    <div class="day-progress" aria-hidden="true"><span class="day-progress-fill" style="width:${progress}%"></span></div>
  </div>`;
}

export function renderDaySummary(template, exercises, completedIds, state) {
  const total = exercises.length;
  const done = completedIds.size;
  const meta = template?.programMeta || {};
  const programName = state?.settings?.programName || state?.settings?.program || meta.program || "";
  const week = meta.week;
  const phase = meta.cycle || meta.phase;

  const metaParts = [];
  if (week) metaParts.push(`Week ${week}`);
  if (phase) metaParts.push(`Cycle ${phase}`);

  return `<header class="day-summary">
    <h2 class="day-summary-title">${escapeHtml(template?.name || "Training day")}</h2>
    ${metaParts.length ? `<p class="day-summary-meta">${escapeHtml(metaParts.join(" · "))}${programName ? ` · ${escapeHtml(programName)}` : ""}</p>` : (programName ? `<p class="day-summary-meta">${escapeHtml(programName)}</p>` : "")}
    <p class="day-summary-stats">${total} exercise${total === 1 ? "" : "s"} · <span class="completion-stat">${done} of ${total} complete</span></p>
  </header>`;
}

export function renderExerciseChecklist(template, exercises, completedIds) {
  const dayId = stableDayId(template, template.day);
  return `<ul class="exercise-list" role="list">
    ${exercises.map((exercise, exerciseIndex) => renderExerciseItem(
      exercise,
      exerciseIndex,
      dayId,
      completedIds.has(stableExerciseId(dayId, exerciseIndex))
    )).join("")}
  </ul>`;
}

export function renderExerciseItem(exercise, exerciseIndex, dayId, completed) {
  const id = stableExerciseId(dayId, exerciseIndex);
  const prescription = formatPrescriptionCanonical(exercise);
  const category = exercise?.category || (exercise?.type === "run" ? "Cardio" : "");
  const hasAmrap = (exercise?.sets || []).some((set) => set.amrap);
  const checkboxId = `exercise-${id}`;

  return `<li class="exercise-item${completed ? " is-complete" : ""}">
    <label class="exercise-row" for="${escapeAttr(checkboxId)}">
      <input class="exercise-check" type="checkbox" id="${escapeAttr(checkboxId)}" data-action="toggle-exercise" data-exercise-id="${escapeAttr(id)}"${completed ? " checked" : ""} aria-label="Mark ${escapeAttr(exercise?.name || "exercise")} complete">
      <span class="exercise-body">
        <span class="exercise-name${completed ? " is-struck" : ""}">${escapeHtml(exercise?.name || "Exercise")}</span>
        ${prescription ? `<span class="exercise-prescription">${formatMultiline(prescription)}</span>` : ""}
        ${hasAmrap || (category && category !== "run")
          ? `<span class="exercise-meta">
              ${hasAmrap ? `<span class="exercise-tag">AMRAP</span>` : ""}
              ${category && category !== "run" ? `<span class="exercise-category">${escapeHtml(category)}</span>` : ""}
            </span>`
          : ""}
      </span>
    </label>
  </li>`;
}

export function renderHistoryScreen(state) {
  const filters = state.historyFilters || {};
  const allItems = buildHistoryItems(state);
  const filtered = filterHistoryItems(allItems, filters);
  const sorted = sortHistoryItems(filtered, filters.sort || "newest");
  const grouped = groupHistoryByDate(sorted);
  const hasFilters = historyFiltersActive(filters);

  return `<section class="screen history-screen">
    <header class="screen-header">
      <h2 class="screen-title">History</h2>
      <p class="screen-subtitle">Exercise completions and past activity.</p>
    </header>
    ${renderHistoryFilters(state)}
  <div class="history-results">
    ${!allItems.length
      ? `<div class="empty-state">${mascot("empty-mascot")}<h3 class="empty-title">No history yet</h3><p class="empty-text">Completed exercises and logged activity will appear here.</p></div>`
      : !sorted.length
        ? `<div class="empty-state"><h3 class="empty-title">No matches</h3><p class="empty-text">Try adjusting your filters or search.</p>${hasFilters ? `<button class="btn" type="button" data-action="clear-filters">Clear filters</button>` : ""}</div>`
        : grouped.map(([dateLabel, items]) => renderHistoryDateGroup(dateLabel, items)).join("")}
  </div>
  </section>`;
}

export function renderHistoryFilters(state) {
  const filters = state.historyFilters || {};
  const templates = sortTemplates(state.templates || []);
  const exerciseOptions = uniqueExerciseNames(state);

  return `<div class="history-filters">
    <div class="history-filters-bar">
      <label class="search-field">
        <span class="sr-only">Search history</span>
        <input class="input search-input" type="search" name="query" placeholder="Search" value="${escapeAttr(filters.query || "")}" data-bind="history-filter" autocomplete="off">
      </label>
      <button class="btn btn-ghost filter-toggle" type="button" data-action="toggle-filters" aria-expanded="false" aria-controls="history-filters-panel">Filters</button>
    </div>
    <div class="filter-chips" role="group" aria-label="Activity type">
      ${ACTIVITY_TYPES.map((type) => {
        const active = (filters.activityType || "all") === type.id ? " active" : "";
        return `<button class="chip${active}" type="button" data-action="set-activity-type" data-activity-type="${type.id}">${type.label}</button>`;
      }).join("")}
    </div>
    <div class="panel filter-panel" id="history-filters-panel" hidden>
      <div class="filter-grid">
        <label class="field">
          <span class="field-label">Exercise</span>
          <select class="input" name="exercise" data-bind="history-filter">
            <option value="">All exercises</option>
            ${exerciseOptions.map((name) => `<option value="${escapeAttr(name)}"${filters.exercise === name ? " selected" : ""}>${escapeHtml(name)}</option>`).join("")}
          </select>
        </label>
        <label class="field">
          <span class="field-label">Program day</span>
          <select class="input" name="programDay" data-bind="history-filter">
            <option value="">All days</option>
            ${templates.map((day) => `<option value="${escapeAttr(String(day.day))}"${String(filters.programDay) === String(day.day) ? " selected" : ""}>${escapeHtml(day.name || `Day ${day.day}`)}</option>`).join("")}
          </select>
        </label>
        <label class="field">
          <span class="field-label">From</span>
          <input class="input" type="date" name="dateFrom" value="${escapeAttr(filters.dateFrom || "")}" data-bind="history-filter">
        </label>
        <label class="field">
          <span class="field-label">To</span>
          <input class="input" type="date" name="dateTo" value="${escapeAttr(filters.dateTo || "")}" data-bind="history-filter">
        </label>
        <label class="field">
          <span class="field-label">Sort</span>
          <select class="input" name="sort" data-bind="history-filter">
            <option value="newest"${(filters.sort || "newest") === "newest" ? " selected" : ""}>Newest first</option>
            <option value="oldest"${filters.sort === "oldest" ? " selected" : ""}>Oldest first</option>
          </select>
        </label>
      </div>
      <button class="btn btn-ghost" type="button" data-action="clear-filters">Clear filters</button>
    </div>
  </div>`;
}

function renderHistoryDateGroup(dateLabel, items) {
  return `<section class="history-group">
    <h3 class="history-date">${escapeHtml(dateLabel)}</h3>
    <ul class="history-list" role="list">
      ${items.map(renderHistoryRow).join("")}
    </ul>
  </section>`;
}

function renderHistoryRow(item) {
  const typeLabel = historyTypeLabel(item.type);
  return `<li class="history-row">
    <div class="history-row-main">
      <div class="history-row-top">
        <span class="history-time">${escapeHtml(formatDateTime(item.when))}</span>
        <span class="history-type">${escapeHtml(typeLabel)}</span>
      </div>
      <div class="history-row-title">${escapeHtml(item.title)}</div>
      <div class="history-row-meta">${escapeHtml(item.subtitle)}</div>
      ${item.prescription ? `<div class="history-row-prescription">${formatMultiline(item.prescription)}</div>` : ""}
    </div>
    <div class="history-row-actions">
      <button class="btn-overflow" type="button" data-action="delete-history" data-type="${escapeAttr(item.deleteType)}" data-id="${escapeAttr(item.id)}" aria-label="Delete ${escapeAttr(typeLabel)}">Delete</button>
    </div>
  </li>`;
}

export function renderBodyweightScreen(state) {
  const entries = Array.isArray(state.bodyweight) ? state.bodyweight : [];
  const current = entries[0];
  const trend7 = weightTrend(entries, 7);
  const trend30 = weightTrend(entries, 30);
  const today = new Date().toISOString().slice(0, 10);
  const unit = state.settings?.unit || "lb";

  return `<section class="screen bodyweight-screen">
    <header class="screen-header">
      <h2 class="screen-title">Bodyweight</h2>
      <p class="screen-subtitle">${current
        ? `Current ${formatNumber(current.weight, 1)} ${escapeHtml(unit)}`
        : "Track weight locally with trends and history."}</p>
    </header>

    <div class="metric-grid">
      <div class="stat">
        <div class="metric-label">Current</div>
        <div class="metric-value">${current ? `${formatNumber(current.weight, 1)} ${escapeHtml(unit)}` : "None"}</div>
      </div>
      <div class="stat">
        <div class="metric-label">7 day</div>
        <div class="metric-value">${escapeHtml(formatTrend(trend7, formatNumber))}</div>
      </div>
      <div class="stat">
        <div class="metric-label">30 day</div>
        <div class="metric-value">${escapeHtml(formatTrend(trend30, formatNumber))}</div>
      </div>
    </div>

    <div class="chart-wrap">
      <canvas id="bodyweight-chart" width="360" height="130" aria-label="Bodyweight chart"></canvas>
    </div>

    <form class="panel bodyweight-form" data-action="add-bodyweight">
      <h3 class="settings-heading">Log weight</h3>
      <div class="filter-grid">
        <label class="field"><span class="field-label">Date</span><input class="input" type="date" name="date" value="${today}" required></label>
        <label class="field"><span class="field-label">Weight (${escapeHtml(unit)})</span><input class="input" type="number" step="0.1" inputmode="decimal" name="weight" placeholder="192.4" required></label>
      </div>
      <button class="btn btn-primary" type="submit">Save entry</button>
    </form>

    <section class="settings-section">
      <h3 class="settings-heading">Entries</h3>
      ${entries.length
        ? `<ul class="bodyweight-list">${entries.map(renderBodyweightRow).join("")}</ul>`
        : `<div class="empty-state compact"><p class="empty-text">No bodyweight entries yet.</p></div>`}
    </section>
  </section>`;
}

export function renderFastingScreen(state) {
  const prefs = state.fasting || {};
  const blocks = Array.isArray(state.fastingBlocks) ? state.fastingBlocks : [];
  const current = activeBlock(blocks);
  const past = blocks.filter((block) => block.endedAt);
  const unit = state.settings?.unit || "lb";
  const weightLabel = formatWeightLabel(latestRegisteredWeight(state.bodyweight || []), unit);
  const fastingHours = hoursForKind(prefs, "fasting");
  const eatingHours = hoursForKind(prefs, "eating");
  const previewStart = !current && state.fastingStartedAtDraft
    ? {
      kind: "fasting",
      hours: fastingHours,
      startedAt: parseDatetimeLocalValue(state.fastingStartedAtDraft)
    }
    : null;
  const remaining = current
    ? remainingMs(current, Date.now(), prefs)
    : previewStart
      ? remainingMs(previewStart, Date.now(), prefs)
      : 0;
  const preview = fastingPreviewPayload(state).body;
  const permission = state.notifyPermission || "default";
  const lead = Number(prefs.notifyLeadMinutes) || MIN_NOTIFY_LEAD_MINUTES;
  const interval = Number(prefs.notifyIntervalMinutes) || MIN_NOTIFY_INTERVAL_MINUTES;
  const next = current ? nextKind(current.kind) : "eating";

  return `<section class="screen fasting-screen">
    <header class="screen-header">
      <h2 class="screen-title">Fasting</h2>
      <p class="screen-subtitle">${current
        ? `${escapeHtml(statusLabel(current.kind))} ${current.hours || fastingHours}h · next ${escapeHtml(statusLabel(next))} ${hoursForKind(prefs, next)}h`
        : `${fastingHours}h fasting / ${eatingHours}h eating · latest weight ${escapeHtml(weightLabel)}`}</p>
    </header>

    <div class="fasting-timer-card${current ? ` is-${current.kind}` : ""}">
      <div class="fasting-status">${current ? escapeHtml(statusLabel(current.kind)) : "Idle"}</div>
      <div class="fasting-elapsed" id="fasting-elapsed">${formatElapsedClock(remaining)}</div>
      <p class="fasting-timer-note" id="fasting-timer-note">${current
        ? `${current.hours || hoursForKind(prefs, current.kind)}h block · ${formatElapsed(elapsedMs(current.startedAt))} in · ${statusLabel(next)} ${hoursForKind(prefs, next)}h next`
        : "Set fasting and eating hours. The two blocks cycle until you stop."}</p>
      <div class="button-row">
        ${current
          ? `<button class="btn btn-primary" type="button" data-action="switch-fasting">Start ${statusLabel(next).toLowerCase()} now</button>
             <button class="btn" type="button" data-action="stop-fasting">Stop cycle</button>`
          : `<button class="btn btn-primary" type="button" data-action="start-fasting" data-kind="fasting">Start ${fastingHours}h fast</button>
             <button class="btn" type="button" data-action="start-fasting" data-kind="eating">Start ${eatingHours}h eat</button>`}
      </div>
    </div>

    <section class="settings-section">
      <h3 class="settings-heading">Fast started at</h3>
      <div class="panel">
        <p class="field-note">${current
          ? "Backdate this if the current block already began."
          : "Set when the fast began, then start. Use this if you are already mid-fast."}</p>
        <label class="field">
          <span class="field-label">Started at</span>
          <input class="input" type="datetime-local" step="60" data-bind="fasting-started-at" value="${escapeAttr(toDatetimeLocalValue(current?.startedAt || (state.fastingStartedAtDraft ? parseDatetimeLocalValue(state.fastingStartedAtDraft) : "")))}">
        </label>
      </div>
    </section>

    <section class="settings-section">
      <h3 class="settings-heading">Blocks</h3>
      <div class="panel">
        <p class="field-note">Fasting and eating are hour windows. They cycle automatically.</p>
        <div class="filter-grid">
          <label class="field">
            <span class="field-label">Fasting hours</span>
            <input class="input" type="number" name="fastingHours" min="1" max="48" step="1" value="${escapeAttr(fastingHours)}" data-bind="fasting-setting">
          </label>
          <label class="field">
            <span class="field-label">Eating hours</span>
            <input class="input" type="number" name="eatingHours" min="1" max="48" step="1" value="${escapeAttr(eatingHours)}" data-bind="fasting-setting">
          </label>
        </div>
        <div class="filter-chips" role="group" aria-label="Cycle presets">
          ${CYCLE_PRESETS.map((preset) => {
            const active = fastingHours === preset.fasting && eatingHours === preset.eating ? " active" : "";
            return `<button class="chip${active}" type="button" data-action="set-fasting-cycle" data-fasting-hours="${preset.fasting}" data-eating-hours="${preset.eating}">${preset.label}</button>`;
          }).join("")}
        </div>
      </div>
    </section>

    <section class="settings-section">
      <h3 class="settings-heading">Period pings</h3>
      <div class="panel">
        <label class="fasting-check">
          <input type="checkbox" name="notifyEnabled" data-bind="fasting-setting"${prefs.notifyEnabled ? " checked" : ""}>
          <span>Send reminders and start/end pings</span>
        </label>
        <div class="settings-row">
          <span class="settings-label">Permission</span>
          <span class="settings-value">${escapeHtml(notifyPermissionLabel(permission))}</span>
        </div>
        ${permission !== "granted"
          ? `<button class="btn btn-ghost" type="button" data-action="enable-fasting-notify">Allow notifications</button>`
          : ""}
        <label class="field">
          <span class="field-label">Remind every (minutes)</span>
          <input class="input" type="number" name="notifyIntervalMinutes" min="${MIN_NOTIFY_INTERVAL_MINUTES}" step="5" value="${escapeAttr(interval)}" data-bind="fasting-setting">
        </label>
        <div class="filter-chips" role="group" aria-label="Reminder interval">
          ${FASTING_REMINDER_PRESETS.map((minutes) => {
            const active = interval === minutes ? " active" : "";
            const label = minutes >= 60 ? `${minutes / 60}h` : `${minutes}m`;
            return `<button class="chip${active}" type="button" data-action="set-fasting-interval" data-minutes="${minutes}">${label}</button>`;
          }).join("")}
        </div>
        <p class="field-note">Reminders fire every ${MIN_NOTIFY_INTERVAL_MINUTES}, 10, 15… minutes during a block, even if Lifti is closed. Pings are stored on the device. Use Chrome or an installed Lifti; iPhone cannot schedule closed-app pings without a push server.</p>
        <label class="field">
          <span class="field-label">Warn before end (minutes)</span>
          <input class="input" type="number" name="notifyLeadMinutes" min="${MIN_NOTIFY_LEAD_MINUTES}" step="5" value="${escapeAttr(lead)}" data-bind="fasting-setting">
        </label>
        <div class="filter-chips" role="group" aria-label="Warning lead time">
          ${FASTING_LEAD_PRESETS.map((minutes) => {
            const active = lead === minutes ? " active" : "";
            const label = minutes >= 60 ? `${minutes / 60}h` : `${minutes}m`;
            return `<button class="chip${active}" type="button" data-action="set-fasting-lead" data-minutes="${minutes}">${label}</button>`;
          }).join("")}
        </div>
        <p class="field-note">Also pings at the start of a block and ${MIN_NOTIFY_LEAD_MINUTES}+ minutes before it ends.</p>
        <label class="field">
          <span class="field-label">Message template</span>
          <textarea class="input" name="notifyMessage" data-bind="fasting-setting" rows="3" placeholder="{event}: {status} · {remaining} left · next {next}. Weight {weight}.">${escapeHtml(prefs.notifyMessage || "")}</textarea>
        </label>
        <p class="field-note">Tokens: ${NOTIFY_TOKENS.map((token) => `{${token}}`).join(" ")}</p>
        <div class="field">
          <span class="field-label">Preview</span>
          <p class="fasting-preview" id="fasting-message-preview">${escapeHtml(preview)}</p>
        </div>
        <button class="btn" type="button" data-action="test-fasting-notify">Send test ping</button>
      </div>
    </section>

    <section class="settings-section">
      <h3 class="settings-heading">Log</h3>
      ${past.length
        ? `<ul class="fasting-log">${past.map((block) => renderFastingLogRow(block, prefs)).join("")}</ul>`
        : `<div class="empty-state compact"><p class="empty-text">Finished fasting and eating blocks will land here.</p></div>`}
    </section>
  </section>`;
}

function renderFastingLogRow(block, prefs) {
  const planned = block.hours || hoursForKind(prefs, block.kind);
  const duration = formatElapsed(blockDurationSeconds(block) * 1000);
  return `<li class="fasting-log-row">
    <div>
      <div class="history-row-top">
        <span class="history-time">${escapeHtml(formatDateTime(block.startedAt))}</span>
        <span class="history-type">${escapeHtml(statusLabel(block.kind))}</span>
      </div>
      <div class="history-row-title">${escapeHtml(`${planned}h ${statusLabel(block.kind).toLowerCase()}`)}</div>
      <div class="history-row-meta">${escapeHtml(duration)}</div>
    </div>
    <button class="btn-overflow" type="button" data-action="delete-history" data-type="fasting" data-id="${escapeAttr(block.id)}" aria-label="Delete fasting block">Delete</button>
  </li>`;
}

function notifyPermissionLabel(permission) {
  if (permission === "granted") return "Allowed";
  if (permission === "denied") return "Blocked";
  if (permission === "unsupported") return "Unavailable";
  return "Not asked";
}

function liveFastingPreferences(state = {}) {
  const prefs = { ...(state.fasting || {}) };
  const textarea = root?.querySelector?.("textarea[name=\"notifyMessage\"]")
    || document.querySelector("textarea[name=\"notifyMessage\"]");
  if (textarea) prefs.notifyMessage = textarea.value;
  return prefs;
}

function previewBlockFromDraft(state, prefs) {
  const current = activeBlock(state.fastingBlocks);
  if (current) return current;
  if (!state.fastingStartedAtDraft) return null;
  return {
    kind: "fasting",
    hours: hoursForKind(prefs, "fasting"),
    startedAt: parseDatetimeLocalValue(state.fastingStartedAtDraft)
  };
}

export function fastingPreviewPayload(state = {}, now = Date.now()) {
  const prefs = liveFastingPreferences(state);
  const unit = state.settings?.unit || "lb";
  return buildPreviewNotificationPayload({
    preferences: prefs,
    blocks: state.fastingBlocks,
    startedAtDraft: state.fastingStartedAtDraft,
    weightLabel: formatWeightLabel(latestRegisteredWeight(state.bodyweight || []), unit),
    now
  });
}

export function tickFastingClock(state = {}) {
  const prefs = state.fasting || {};
  const current = activeBlock(state.fastingBlocks) || previewBlockFromDraft(state, prefs);
  const elapsedEl = document.getElementById("fasting-elapsed");
  if (elapsedEl) {
    elapsedEl.textContent = current
      ? formatElapsedClock(remainingMs(current, Date.now(), prefs))
      : "00:00:00";
  }

  const noteEl = document.getElementById("fasting-timer-note");
  if (noteEl && current) {
    const next = nextKind(current.kind);
    noteEl.textContent = `${current.hours || hoursForKind(prefs, current.kind)}h block · ${formatElapsed(elapsedMs(current.startedAt))} in · ${statusLabel(next)} ${hoursForKind(prefs, next)}h next`;
  }

  const previewEl = document.getElementById("fasting-message-preview");
  if (!previewEl) return;
  previewEl.textContent = fastingPreviewPayload(state).body;
}

function renderBodyweightRow(item) {
  return `<li class="bodyweight-row">
    <div class="bodyweight-fields">
      <label class="field">
        <span class="field-label">Date</span>
        <input class="input" type="date" data-bind="bodyweight" data-field="date" data-id="${escapeAttr(item.id)}" value="${escapeAttr(item.date)}">
      </label>
      <label class="field">
        <span class="field-label">Weight</span>
        <input class="input" type="number" step="0.1" inputmode="decimal" data-bind="bodyweight" data-field="weight" data-id="${escapeAttr(item.id)}" value="${escapeAttr(item.weight)}">
      </label>
    </div>
    <button class="btn-overflow" type="button" data-action="delete-bodyweight" data-id="${escapeAttr(item.id)}" aria-label="Delete bodyweight entry">Delete</button>
  </li>`;
}

/* The chart is drawn at a deliberately low resolution and upscaled by CSS with
   `image-rendering: pixelated`, so every plotted block lands on a pixel grid. */
const CHART_COLORS = {
  background: "#292c37",
  grid: "#414655",
  line: "#ffd23f",
  point: "#ffffff",
  text: "#c3b1f2"
};

function drawBodyweightChart(items) {
  const canvas = document.getElementById("bodyweight-chart");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const width = canvas.width;
  const height = canvas.height;
  const data = sortBodyweightAscending(items).slice(-30);

  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = CHART_COLORS.background;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = CHART_COLORS.grid;
  for (let y = 8; y < height; y += 16) {
    for (let x = 4; x < width; x += 8) {
      ctx.fillRect(x, y, 1, 1);
    }
  }

  if (data.length < 2) {
    ctx.fillStyle = CHART_COLORS.text;
    ctx.font = '8px "Press Start 2P", monospace';
    ctx.textAlign = "center";
    ctx.fillText("LOG 2 ENTRIES", width / 2, height / 2);
    return;
  }

  const weights = data.map((item) => Number(item.weight));
  const min = Math.min(...weights) - 1;
  const max = Math.max(...weights) + 1;
  const plotX = (index) => Math.round(10 + index * ((width - 20) / (data.length - 1)));
  const plotY = (weight) =>
    Math.round(height - 12 - ((weight - min) / Math.max(1, max - min)) * (height - 24));

  const points = data.map((item, index) => [plotX(index), plotY(Number(item.weight))]);

  ctx.fillStyle = CHART_COLORS.line;
  for (let i = 0; i < points.length - 1; i += 1) {
    plotLine(ctx, points[i], points[i + 1], 2);
  }

  points.forEach(([x, y]) => {
    ctx.fillStyle = CHART_COLORS.point;
    ctx.fillRect(x - 1, y - 1, 3, 3);
  });
}

function plotLine(ctx, [x0, y0], [x1, y1], thickness) {
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const stepX = x0 < x1 ? 1 : -1;
  const stepY = y0 < y1 ? 1 : -1;
  let error = dx + dy;

  for (;;) {
    ctx.fillRect(x, y, thickness, thickness);
    if (x === x1 && y === y1) return;
    const doubled = 2 * error;
    if (doubled >= dy) {
      error += dy;
      x += stepX;
    }
    if (doubled <= dx) {
      error += dx;
      y += stepY;
    }
  }
}

function storagePersistenceLabel(status) {
  if (status === "persisted") return "Permanent";
  if (status === "best-effort") return "Can be cleared";
  return "Unknown";
}

export function renderSettingsScreen(state) {
  const settings = state.settings || {};
  const templates = Array.isArray(state.templates) ? state.templates : [];
  const programName = settings.programName || settings.program || "No program";
  const programDescription = settings.programDescription || settings.description || "";
  const importDate = settings.programImportedAt || settings.importedAt || "";

  return `<section class="screen settings-screen">
    <header class="screen-header">
      <h2 class="screen-title">Settings</h2>
    </header>

    <section class="settings-section">
      <h3 class="settings-heading">Program</h3>
      <div class="panel">
        <div class="settings-row">
          <span class="settings-label">Active program</span>
          <span class="settings-value">${escapeHtml(programName)}</span>
        </div>
        ${programDescription ? `<p class="settings-description">${escapeHtml(programDescription)}</p>` : ""}
        <div class="settings-row">
          <span class="settings-label">Training days</span>
          <span class="settings-value">${templates.length}</span>
        </div>
        ${importDate ? `<div class="settings-row"><span class="settings-label">Imported</span><span class="settings-value">${escapeHtml(formatDate(importDate))}</span></div>` : ""}
        <div class="button-row">
          <button class="btn btn-primary" type="button" data-action="import-program-trigger">Replace program</button>
          <button class="btn" type="button" data-action="export-program">Export program</button>
        </div>
        <input class="sr-only" id="import-program-file" type="file" accept="application/json,.json" data-bind="import-program">
        ${state.importError ? `<p class="field-error" role="alert">${escapeHtml(state.importError)}</p>` : ""}
      </div>
    </section>

    <section class="settings-section">
      <h3 class="settings-heading">Data</h3>
      <div class="panel">
        <div class="settings-row">
          <span class="settings-label">Storage</span>
          <span class="settings-value">${escapeHtml(storagePersistenceLabel(state.storagePersistence))}</span>
        </div>
        ${state.storagePersistence === "best-effort" ? `<p class="settings-description">The browser may clear Lifti&rsquo;s data to reclaim space. Installing Lifti to your home screen usually makes storage permanent &mdash; export a backup in the meantime.</p>` : ""}
        <div class="button-row">
          <button class="btn" type="button" data-action="export-backup">Export all</button>
          <button class="btn" type="button" data-action="import-backup-trigger">Import backup</button>
        </div>
        <input class="sr-only" id="import-backup-file" type="file" accept="application/json,.json" data-bind="import-backup">
        ${state.exportMessage ? `<p class="field-note">${escapeHtml(state.exportMessage)}</p>` : ""}
        <button class="btn btn-danger" type="button" data-action="clear-data">Clear local data</button>
      </div>
    </section>

    <section class="settings-section">
      <h3 class="settings-heading">App</h3>
      <div class="panel">
        ${state.canInstall ? `<button class="btn btn-primary" type="button" data-action="prompt-install">Install app</button>` : ""}
        <div class="settings-row">
          <span class="settings-label">Version</span>
          <span class="settings-value">${APP_VERSION}</span>
        </div>
      </div>
    </section>
  </section>`;
}

function buildHistoryItems(state) {
  const items = [];

  (state.completions || []).forEach((item) => {
    items.push({
      id: item.id,
      type: "completion",
      deleteType: "completion",
      when: item.completedAt,
      title: item.exerciseName || "Exercise",
      subtitle: [item.programDayName, item.programName].filter(Boolean).join(" · ") || `Day ${item.programDayNumber || ""}`,
      prescription: item.prescription || "",
      exerciseName: item.exerciseName,
      programDay: item.programDayNumber
    });
  });

  (state.sessions || []).filter((session) => session.status === "finished").forEach((session) => {
    items.push({
      id: session.id,
      type: "workout",
      deleteType: "workout",
      when: session.endedAt || session.startedAt,
      title: session.templateName || "Workout",
      subtitle: formatDuration(session.durationSeconds || 0),
      prescription: "",
      exerciseName: session.templateName,
      programDay: ""
    });
  });

  (state.runs || []).forEach((run) => {
    items.push({
      id: run.id,
      type: "run",
      deleteType: "run",
      when: run.endTime || run.startTime,
      title: `${formatNumber(run.distance, 2)} mi run`,
      subtitle: `${formatDuration(run.durationSeconds)} · ${formatPace(run.averagePace)}`,
      prescription: run.notes || "",
      exerciseName: "Run",
      programDay: ""
    });
  });

  (state.bodyweight || []).forEach((entry) => {
    items.push({
      id: entry.id,
      type: "bodyweight",
      deleteType: "bodyweight",
      when: entry.date,
      title: `${formatNumber(entry.weight, 1)} lb`,
      subtitle: "Bodyweight entry",
      prescription: "",
      exerciseName: "Bodyweight",
      programDay: ""
    });
  });

  (state.fastingBlocks || []).forEach((block) => {
    items.push({
      id: block.id,
      type: "fasting",
      deleteType: "fasting",
      when: block.endedAt || block.startedAt,
      title: `${block.hours || ""}h ${statusLabel(block.kind)}`.trim(),
      subtitle: formatElapsed(blockDurationSeconds(block) * 1000),
      prescription: "",
      exerciseName: statusLabel(block.kind),
      programDay: ""
    });
  });

  return items;
}

function filterHistoryItems(items, filters) {
  const query = String(filters.query || "").trim().toLowerCase();
  const activityType = filters.activityType || "all";

  return items.filter((item) => {
    if (activityType !== "all" && item.type !== activityTypeSingular(activityType)) return false;
    if (filters.exercise && item.exerciseName !== filters.exercise) return false;
    if (filters.programDay && String(item.programDay) !== String(filters.programDay)) return false;
    if (filters.dateFrom && String(item.when).slice(0, 10) < filters.dateFrom) return false;
    if (filters.dateTo && String(item.when).slice(0, 10) > filters.dateTo) return false;
    if (!query) return true;
    const haystack = [item.title, item.subtitle, item.prescription, item.exerciseName].join(" ").toLowerCase();
    return haystack.includes(query);
  });
}

function sortHistoryItems(items, sort) {
  const dir = sort === "oldest" ? 1 : -1;
  return [...items].sort((a, b) => dir * (new Date(a.when).getTime() - new Date(b.when).getTime()));
}

function groupHistoryByDate(items) {
  const groups = new Map();
  items.forEach((item) => {
    const key = formatDateHeading(item.when);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  });
  return [...groups.entries()];
}

function historyFiltersActive(filters) {
  return Boolean(
    filters.query ||
    (filters.activityType && filters.activityType !== "all") ||
    filters.exercise ||
    filters.programDay ||
    filters.dateFrom ||
    filters.dateTo ||
    (filters.sort && filters.sort !== "newest")
  );
}

function activityTypeSingular(type) {
  if (type === "completions") return "completion";
  if (type === "workouts") return "workout";
  return type;
}

function historyTypeLabel(type) {
  if (type === "completion") return "Exercise";
  if (type === "workout") return "Legacy workout";
  if (type === "run") return "Run";
  if (type === "bodyweight") return "Bodyweight";
  if (type === "fasting") return "Fasting";
  return type;
}

function uniqueExerciseNames(state) {
  const names = new Set();
  (state.completions || []).forEach((item) => { if (item.exerciseName) names.add(item.exerciseName); });
  (state.templates || []).forEach((day) => {
    (day.exercises || []).forEach((exercise) => { if (exercise.name) names.add(exercise.name); });
  });
  return [...names].sort((a, b) => a.localeCompare(b));
}

function completedExerciseIds(completions, template) {
  const dayId = stableDayId(template, template?.day);
  const ids = new Set();
  completions.forEach((item) => {
    if (item.programDayId === dayId || Number(item.programDayNumber) === Number(template?.day)) {
      if (item.exerciseId) ids.add(item.exerciseId);
    }
  });
  return ids;
}

function resolveSelectedDay(state, templates) {
  const selected = Number(state.selectedDay) || 1;
  const days = templates.map((item) => Number(item.day));
  if (days.includes(selected)) return selected;
  return days[0] || 1;
}

function sortTemplates(templates) {
  return [...templates].sort((a, b) => Number(a.day) - Number(b.day));
}

function isTypingTarget(target) {
  if (!target) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function formatNumber(value, digits = 0) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return "0";
  return parsed.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs) return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function formatPace(secondsPerMile) {
  const pace = Number(secondsPerMile) || 0;
  return pace > 0 ? `${formatDuration(pace)} /mi` : "—";
}

function formatDate(value) {
  if (!value) return "";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
}

function formatDateHeading(value) {
  if (!value) return "Unknown date";
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (sameCalendarDay(date, today)) return "Today";
  if (sameCalendarDay(date, yesterday)) return "Yesterday";
  return new Intl.DateTimeFormat(undefined, { weekday: "long", month: "short", day: "numeric", year: "numeric" }).format(date);
}

function formatDateTime(value) {
  if (!value) return "";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

function sameCalendarDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatMultiline(value) {
  return escapeHtml(value).replaceAll("\n", "<br>");
}

function escapeAttr(value) {
  return escapeHtml(value);
}

/* Pixel-art icons. Each sprite is a list of [row, xStart, xEnd] spans on a
   16x16 grid, rendered as one rect per span so it stays crisp at any size. */

function pixelIcon(spans) {
  const rects = spans
    .map(([y, x0, x1]) => `<rect x="${x0}" y="${y}" width="${x1 - x0 + 1}" height="1"/>`)
    .join("");
  return `<svg viewBox="0 0 16 16" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true">${rects}</svg>`;
}

const SPRITE_DUMBBELL = [
  [4, 3, 4], [4, 11, 12],
  [5, 1, 4], [5, 11, 14],
  [6, 1, 4], [6, 11, 14],
  [7, 1, 14],
  [8, 1, 14],
  [9, 1, 4], [9, 11, 14],
  [10, 1, 4], [10, 11, 14],
  [11, 3, 4], [11, 11, 12]
];

const SPRITE_SCALE = [
  [1, 6, 9],
  [2, 7, 8],
  [3, 1, 14],
  [4, 2, 3], [4, 7, 8], [4, 12, 13],
  [5, 0, 5], [5, 7, 8], [5, 10, 15],
  [6, 1, 4], [6, 7, 8], [6, 11, 14],
  [7, 2, 3], [7, 7, 8], [7, 12, 13],
  [8, 7, 8],
  [9, 7, 8],
  [10, 7, 8],
  [11, 7, 8],
  [12, 7, 8],
  [13, 4, 11],
  [14, 3, 12]
];

const SPRITE_HOURGLASS = [
  [1, 2, 13],
  [2, 2, 13],
  [3, 4, 11],
  [4, 5, 10],
  [5, 6, 9],
  [6, 7, 8],
  [7, 7, 8],
  [8, 6, 9],
  [9, 5, 10],
  [10, 4, 11],
  [11, 3, 12],
  [12, 2, 13],
  [13, 2, 13],
  [14, 2, 13]
];

const SPRITE_FORK = [
  [1, 2, 2], [1, 4, 4], [1, 6, 6], [1, 8, 8],
  [2, 2, 2], [2, 4, 4], [2, 6, 6], [2, 8, 8],
  [3, 2, 2], [3, 4, 4], [3, 6, 6], [3, 8, 8],
  [4, 2, 8],
  [5, 2, 8],
  [6, 4, 6],
  [7, 4, 6],
  [8, 4, 6],
  [9, 4, 6],
  [10, 4, 6],
  [11, 4, 6],
  [12, 4, 6],
  [13, 3, 7],
  [14, 3, 7]
];

const SPRITE_GEAR = [
  [0, 3, 5], [0, 10, 12],
  [1, 3, 5], [1, 10, 12],
  [2, 3, 12],
  [3, 0, 15],
  [4, 0, 15],
  [5, 0, 15],
  [6, 2, 5], [6, 10, 13],
  [7, 2, 5], [7, 10, 13],
  [8, 2, 5], [8, 10, 13],
  [9, 2, 5], [9, 10, 13],
  [10, 0, 15],
  [11, 0, 15],
  [12, 0, 15],
  [13, 3, 12],
  [14, 3, 5], [14, 10, 12],
  [15, 3, 5], [15, 10, 12]
];

const SPRITE_ARROW_LEFT = [
  [3, 9, 11],
  [4, 8, 11],
  [5, 6, 11],
  [6, 4, 11],
  [7, 4, 11],
  [8, 4, 11],
  [9, 4, 11],
  [10, 6, 11],
  [11, 8, 11],
  [12, 9, 11]
];

const SPRITE_ARROW_RIGHT = SPRITE_ARROW_LEFT.map(([y, x0, x1]) => [y, 15 - x1, 15 - x0]);

function iconWorkout() {
  return pixelIcon(SPRITE_DUMBBELL);
}

function iconBodyweight() {
  return pixelIcon(SPRITE_SCALE);
}

function iconHistory() {
  return pixelIcon(SPRITE_HOURGLASS);
}

function iconFasting() {
  return pixelIcon(SPRITE_FORK);
}

function iconSettings() {
  return pixelIcon(SPRITE_GEAR);
}

function iconChevronLeft() {
  return pixelIcon(SPRITE_ARROW_LEFT);
}

function iconChevronRight() {
  return pixelIcon(SPRITE_ARROW_RIGHT);
}

function mascot(className) {
  return `<img class="${className}" src="icons/mascot.svg" alt="" width="32" height="32">`;
}