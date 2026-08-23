# AGENTS.md

Lifti is a dependency-free offline PWA: plain ES modules, one stylesheet, and
IndexedDB for storage. There is no build step — the files in the repo root are
what ships.

## Git workflow

**Always commit directly to `main` as a single commit and push it.** Do not
create feature branches, and do not open pull requests, unless the user
explicitly asks for one.

```bash
git add -A
git commit -m "Describe the change"
git push origin main
```

Squash the whole task into one commit. If you have already made several local
commits on `main`, combine them (for example with `git reset --soft`) before
pushing so `main` gains exactly one new commit per task.

## Running and testing

```bash
npm test                              # node --test, unit tests in tests/
python3 -m http.server 8765           # serve the app from the repo root
node scripts/capture-screenshots.mjs  # screenshots (needs `npm i playwright`)
```

`npm test` must pass before pushing. The tests cover logic modules
(`completions.js`, `bodyweight.js`, `program-io.js`, `programs.js`) and do not
touch the DOM, so UI changes also need a manual pass in the browser.

Service worker caching is aggressive: bump `CACHE_VERSION` in
`service-worker.js` whenever you add, rename or remove a precached asset.

## Design system

The app is themed as a 90s handheld console. `REDESIGN.md` documents it in
full; the essentials:

- Keep the colour budget at roughly **60% dark grey, 30% purple, 10% gold**.
  Gold is the only accent — use it for the active state, primary action or key
  number, never for large fills. Reach for the `--grey-*`, `--purple-*` and
  `--gold*` custom properties in `style.css` rather than new hex values.
- No rounded corners and no soft shadows. Surfaces use the shared pixel frame
  (2px `--ink` outline plus `--notch` corner blocks); set `--surface` and
  `--notch` instead of writing new borders.
- Type is `Press Start 2P` for display text and `Jersey 10` for body copy, both
  self-hosted in `fonts/`. Do not add webfont CDN links; the app must work
  offline.
- Icons are pixel sprites defined as 16x16 span lists in `ui.js`. Render them at
  exact multiples of 16px, otherwise the pixels resample and blur.
- The mascot and app icons are generated: edit the `SPRITE` ASCII art in
  `scripts/generate_icons.py` and re-run `python3 scripts/generate_icons.py`
  (needs `pillow`). Never hand-edit `icons/mascot.svg`, `favicon.svg` or the
  PNGs.
