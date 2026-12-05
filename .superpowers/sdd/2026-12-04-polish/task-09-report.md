# Task 09: Loading progress

## Built
- `src/level/load_progress.js`: pure model (files + sizes, bytes per file, one fraction that only goes up, stalled(now), line/step text).
- `src/level/loading.js`: page singleton, `track(response, path)` (counts the stream into the model, returns a normal Response; bodiless doubles and HTTP errors pass through) and `expectSizes()` (registers sizes before the first byte).
- `src/ui/loading_screen.js`: thin DOM layer (step, finish/fade, fail with [Try again], show for the island move). Markup in `index.html`, style in `style.css` (tokens only; `#message` also got [Try again] for errors after the first frame).
- Fetch sites wrapped: `load_level.js`, `textures.js`, `props_view.js`. `kitModelNames` moved to `props_layout.js` (re-exported from props_view) so the Node script can use it.
- `tools/write_sizes.mjs` writes `levels/<name>/sizes.json` and `assets/sizes.json`.

## How progress is computed
Download = 85 %: sum of received bytes over sum of sizes (size = max(announced, received); a done file counts fully; per-file bytes are a running max, the fraction a running max, so retries and late registrations never move it back). Unknown size: mean of the known sizes; no sizes at all: equal weight per file, counted when done. Remaining 15 % = 3 steps in main.js. Only `finish()` (first frame, `data-state=ready`) gives 1. Swallowed failures (missing model, ground fallback, optional 404 capture_points, path_dir not named) mark their files done / drop them, so the bar cannot stop short.

## Why a Node script, not the server
The list sits next to the files, so it also works behind a plain file server (`?sandbox`), and the server needs no new code. Cost: it must be rerun when files change; `tests/load_sizes.test.js` compares every list with the disk and fails until then. Level files themselves are untouched (only sizes.json added).
Sizes are disk sizes: the stream gives decoded bytes also with gzip (verified: bar tracks 0 to 1 smoothly on gzip-serving server).

## Tests
RED: `tests/load_progress.test.js` failed first (modules missing). GREEN: 17 progress tests (totals, partial, cached, bigger than announced, retry reset, late total growth, no sizes, unknown among known, only/drop/settle, line, steps, stalled, track, mid-body failure, expectSizes) + 8 size-list tests. Full suite 807 pass (baseline 782).

## Screenshots (task-09-shots/, phone 844x390 and laptop 1440x800)
`t09-loading-0-*`, `t09-loading-50-*`, `t09-loading-stalled-*`, `t09-loading-error-*`. Cold cache, island_01 throttled to 2.5 MB/s: 29 samples, monotone, lines "Loading the island…", "Loading trees and rocks…", "Getting the tanks ready", ends at 1. Stall (height.u16 held open): "Still loading: the connection is slow" at 20 s, bar 60 %. Error (shore.png 404): message + [Try again], data-state=error.

## Load size
island_01: level 13 MB on disk, ground textures 9.3 MB, atlas 14.9 MB, models for the level a subset of 9 MB.

## Concerns / owner to judge
- Warm cache: files revalidate (304) fast, but headless build time was ~5 s, so the screen is meaningfully shown then; the 0.3 s CSS delay only hides it on a truly instant load. Not a "blink" on a slow phone, since the work after the download is real.
- Strings: initial/moving line is BRAND.md's "Building the arena…"; the stage lines are the brief's. Title is plain text "Team Tanky" (art/brand is not served).
- The play-overlay "Loading the island…" card model is unchanged (tests pass); the loading screen covers it when the move starts. Island move itself not driven end to end in a browser; `levelHref`/token path untouched, its tests pass.
- Audio is not counted.
