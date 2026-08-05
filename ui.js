import {
  stableDayId,
  stableExerciseId,
  formatPrescription as formatPrescriptionCanonical
} from "./completions.js";
import { formatTrend, sortBodyweightAscending, weightTrend } from "./bodyweight.js";

let actions = {};
let root;
let bottomNav;
let installButton;
let keydownHandler = null;
let lastActiveView = null;

const VIEWS = [
  { id: "workout", label: "Workout", icon: iconWorkout },
  { id: "bodyweight", label: "Weight", icon: iconBodyweight },
  { id: "history", label: "History", icon: iconHistory },
  { id: "settings", label: "Settings", icon: iconSettings }
];

const ACTIVITY_TYPES = [
  { id: "all", label: "All" },
  { id: "completions", label: "Exercise completions" },
  { id: "workouts", label: "Legacy workouts" },
  { id: "runs", label: "Runs" },
  { id: "bodyweight", label: "Bodyweight" }
];

const APP_VERSION = "2.0";

export function initUI(nextActions) {
  actions = nextActions || {};
  root = document.getElementById("app");
  bottomNav = document.getElementById("bottom-nav");
  installButton = document.getElementById("install-button");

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
  lastActiveView = activeView;

  renderBottomNav(activeView);
  syncInstallButton(state);
  syncHeaderProgram(state);
  syncHeaderHeight();

  if (state.loading) {
    root.innerHTML = renderLoading();
    return;
  }

  let screen = "";
  if (activeView === "workout") screen = renderWorkoutScreen(state);
  if (activeView === "bodyweight") screen = renderBodyweightScreen(state);
  if (activeView === "history") screen = renderHistoryScreen(state);
  if (activeView === "settings") screen = renderSettingsScreen(state);

  root.innerHTML = `${screen}${renderToast(state)}${renderGlobalAlerts(state)}`;

  if (activeView === "bodyweight") {
    drawBodyweightChart(state.bodyweight || []);
  }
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
  const name = settings.programName || settings.program || metaProgram || "";
  el.textContent = name;
  el.hidden = !name;
}

function syncHeaderHeight() {
  const header = document.querySelector(".app-header");
  if (!header) return;
  document.documentElement.style.setProperty("--header-h", `${header.offsetHeight}px`);
}

function renderLoading() {
  return `<section class="screen" aria-busy="true"><p class="empty">Loading…</p></section>`;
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
}

function handleInput(event) {
  const input = event.target;
  if (input.dataset.bind !== "history-filter" || input.name !== "query") return;
  actions.setHistoryFilter?.({ query: input.value });
}

export function renderWorkoutScreen(state) {
  const templates = Array.isArray(state.templates) ? state.templates : [];
  const sorted = sortTemplates(templates);

  if (!sorted.length) {
    return `<section class="screen workout-screen">
      <div class="empty-state">
        <h2 class="empty-title">No program loaded</h2>
        <p class="empty-text">Import a training program to start checking off exercises day by day.</p>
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

  return `<section class="screen workout-screen">
    ${renderDaySelector(state, sorted, selectedDay)}
    ${renderDaySummary(template, exercises, completedIds, state)}
    ${exercises.length
      ? renderExerciseChecklist(template, exercises, completedIds)
      : `<div class="empty-state compact"><p class="empty-text">No exercises for this day.</p></div>`}
  </section>`;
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
        ${hasAmrap ? `<span class="exercise-tag">AMRAP</span>` : ""}
        ${category && category !== "run" ? `<span class="exercise-category">${escapeHtml(category)}</span>` : ""}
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
      ? `<div class="empty-state"><h3 class="empty-title">No history yet</h3><p class="empty-text">Completed exercises and logged activity will appear here.</p></div>`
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
    <div class="filter-panel" id="history-filters-panel" hidden>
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
      <div class="metric">
        <div class="metric-label">Current</div>
        <div class="metric-value">${current ? `${formatNumber(current.weight, 1)} ${escapeHtml(unit)}` : "None"}</div>
      </div>
      <div class="metric">
        <div class="metric-label">7 day</div>
        <div class="metric-value">${escapeHtml(formatTrend(trend7, formatNumber))}</div>
      </div>
      <div class="metric">
        <div class="metric-label">30 day</div>
        <div class="metric-value">${escapeHtml(formatTrend(trend30, formatNumber))}</div>
      </div>
    </div>

    <div class="chart-wrap">
      <canvas id="bodyweight-chart" width="720" height="260" aria-label="Bodyweight chart"></canvas>
    </div>

    <form class="settings-block bodyweight-form" data-action="add-bodyweight">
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

function drawBodyweightChart(items) {
  const canvas = document.getElementById("bodyweight-chart");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const width = canvas.width;
  const height = canvas.height;
  const data = sortBodyweightAscending(items).slice(-30);

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#1a1d21";
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = "rgba(154, 163, 173, 0.18)";
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i += 1) {
    const y = (i * height) / 4;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  if (data.length < 2) {
    ctx.fillStyle = "#9aa3ad";
    ctx.font = "18px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Add two entries for a trend", width / 2, height / 2);
    return;
  }

  const weights = data.map((item) => Number(item.weight));
  const min = Math.min(...weights) - 2;
  const max = Math.max(...weights) + 2;
  const x = (index) => 28 + index * ((width - 56) / Math.max(1, data.length - 1));
  const y = (weight) => height - 26 - ((weight - min) / Math.max(1, max - min)) * (height - 52);

  ctx.strokeStyle = "#4a9eff";
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  data.forEach((item, index) => {
    const px = x(index);
    const py = y(Number(item.weight));
    if (index === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.stroke();

  ctx.fillStyle = "#6ab0ff";
  data.forEach((item, index) => {
    ctx.beginPath();
    ctx.arc(x(index), y(Number(item.weight)), 4, 0, Math.PI * 2);
    ctx.fill();
  });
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
      <div class="settings-block">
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
      <div class="settings-block">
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
      <div class="settings-block">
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

function iconWorkout() {
  return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 6.5 3 10v4l3.5 3.5"/><path d="m17.5 6.5 3.5 3.5v4l-3.5 3.5"/><path d="M9 12h6"/><path d="M12 9v6"/></svg>`;
}

function iconBodyweight() {
  return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="18" height="14" rx="2"/><path d="M8 6V5a4 4 0 0 1 8 0v1"/><path d="M12 11v3"/><path d="m10 13 2-2 2 2"/></svg>`;
}

function iconHistory() {
  return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`;
}

function iconSettings() {
  return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>`;
}

function iconChevronLeft() {
  return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>`;
}

function iconChevronRight() {
  return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>`;
}