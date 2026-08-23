# Lifti Workout Runner Redesign

## Handheld console theme

Lifti is styled as a 90s handheld game console. The app behaviour is unchanged;
the theme is a rewrite of `style.css`, the shell markup in `index.html` and the
presentational parts of `ui.js`.

### Colour budget

Roughly 60 / 30 / 10, defined as custom properties at the top of `style.css`:

- **~60% dark grey** — `--grey-900` page and screen, `--grey-800`/`--grey-700`
  panels, rows and inputs, `--ink` outlines.
- **~30% atomic purple** — `--purple-600` console shell and toolbar buttons,
  `--purple-800` header and control deck, `--purple-900` completed rows,
  `--purple-300` labels and captions.
- **~10% gold** — `--gold` for the accent only: active toolbar tab, primary
  buttons, checked boxes, progress meter, headings, chart line and power LED.
  `--danger` is reserved for destructive actions.

### Pixel treatment

- Every surface uses a square 2px `--ink` outline plus four corner blocks
  painted in `--notch` (the colour behind the component), which chips the
  corners like a low resolution sprite. Buttons add a hard `0 4px 0` shadow and
  drop by 4px while pressed.
- Type is `Press Start 2P` for display text and `Jersey 10` for body copy, both
  self-hosted in `fonts/` (see `fonts/README.md`).
- Toolbar icons are pixel sprites declared in `ui.js` as `[row, xStart, xEnd]`
  spans on a 16x16 grid: dumbbell, balance scale, hourglass, gear. Icon boxes
  are exact multiples of 16px so no pixel lands on a half pixel.
- The bodyweight chart is drawn on a 360x130 canvas and upscaled with
  `image-rendering: pixelated`, with the line rasterised block by block.
- A faint scanline overlay sits over the viewport.

### Mascot

The mascot and app icon are a pixel-art martial artist mid kick, drawn on a
32x32 grid by `scripts/generate_icons.py`. The sprite lives in that file as
ASCII art, one character per pixel, mapped to colours by `PALETTE`; a pass then
traces a one pixel outline around every filled area. Keep the art inside rows
and columns 1..30 so the outline has room. The script writes `icons/mascot.svg`
(used in the header, empty states and the cleared-day panel), `favicon.svg` and
the three PWA icons. Re-run it after editing the sprite:
`python3 scripts/generate_icons.py`.

### Layout

- **Phones** — purple header, content on the dark grey screen, toolbar fixed to
  the bottom.
- **760px and wider (and at least 700px tall)** — the same markup is mounted
  inside a purple handheld: plastic shell, recessed screen well with a power LED
  and "dot matrix" strip, the toolbar as the control deck, and a "Lifti Color"
  brand strip with a speaker grille. `.gb-device`, `.gb-shell`,
  `.gb-screen-frame` and `.gb-screen` are `display: contents` below that
  breakpoint, so the phone layout is unaffected.

### Behaviour changes

- Toasts and error banners render into `#overlay-layer`, which sits outside the
  scrolling screen so they stay pinned inside the console.
- Switching view or training day scrolls the screen back to the top.
- The header program name is hidden when no program is loaded.
- History activity filters are shortened (All / Exercises / Workouts / Runs /
  Weight) and wrap instead of scrolling sideways.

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
4. **Workout** — read-only program day + exercise checklist. Checkbox toggles call `toggleExerciseCompletion(exerciseId)`. Checking every exercise shows the cleared-day panel.
5. **Completions** — IndexedDB store `completions` (DB v2). Stable IDs: `programId::programDayId::exerciseId`. Check writes one record; uncheck deletes that id; writes are idempotent.
6. **History** — merges completions + legacy finished sessions + runs + bodyweight; filterable/searchable; subdued delete with confirm.
7. **Settings** — replace/export program, export/import backup, clear local data, install/version. No editing of program content in-app.

## Offline / migration

- Service worker cache bumped to `v14`; precaches the fonts and mascot sprite.
- Existing templates, sessions, runs, bodyweight, and settings are preserved.
- Active sessions are one-time finalized (no session editor remains).
- Completions are additive; old workout history is not destructively rewritten.
