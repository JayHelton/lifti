# Lifti Workout Runner Redesign

## Removed functionality (from the primary UI)

- Home dashboard
- Running primary navigation / tracker
- Bodyweight tracker was later restored as a primary nav view
- Template editor (`renderTemplateEditor`) and editable exercise/set fields
- Add / remove exercise and set controls
- Add Run forms in templates and sessions
- Start / resume / finish / discard / conflict session workflow
- Set-level completion checkboxes and weight/rep inputs
- Horizontal day-pill selector
- Floating Back button
- Program generator panels (5/3/1, StrongLifts 5×5, 30-day linear squat/bench powerlifting)
- Letter dock icons (H / W / BW / Run)

Generators remain in `programs.js` behind `FEATURES.programGenerators = false` and are not mounted.

## New state and data flow

1. **Boot** — seed defaults if needed → finalize any legacy active sessions to `finished` → load templates, completions, sessions, runs, bodyweight, settings.
2. **Views** — `workout` | `bodyweight` | `history` | `settings`; default `workout`. Persisted via hash + `lifti:activeView`.
3. **Selected day** — `lifti:selectedDay`. Changed only by Previous / Next, program replace (→ Day 1), or invalid-cache recovery (`normalizeSelectedDay`).
4. **Workout** — read-only program day + exercise checklist. Checkbox toggles call `toggleExerciseCompletion(exerciseId)`.
5. **Completions** — IndexedDB store `completions` (DB v2). Stable IDs: `programId::programDayId::exerciseId`. Check writes one record; uncheck deletes that id; writes are idempotent.
6. **History** — merges completions + legacy finished sessions + runs + bodyweight; filterable/searchable; subdued delete with confirm.
7. **Settings** — replace/export program, export/import backup, clear local data, install/version. No editing of program content in-app.

## Offline / migration

- Service worker cache bumped to `v10`; precaches new modules.
- Existing templates, sessions, runs, bodyweight, and settings are preserved.
- Active sessions are one-time finalized (no session editor remains).
- Completions are additive; old workout history is not destructively rewritten.
