# Task 01: Settings and a clean player screen

## Built
- `src/ui/settings.js`: store per the README contract (`tanky.settings`; `getSetting`, `setSetting`, `onSettingChange`; keys and defaults as listed). `createSettings(storage)` is pure (storage passed in); the module-level functions use `localStorage` lazily. Unknown key or wrong type: refused (`setSetting` returns false, no event). Sliders clamp to 0..1. Missing or throwing storage, bad JSON, or out-of-range stored values fall back to defaults per key; writes stay in memory. A listener gets `(key, value, old)`; a throwing listener does not stop the others. Also `QUALITY_CHOICES` and `qualityPressed` (pure, tested).
- `src/ui/settings_sheet.js`: menu button (top left, replaces the gear) and the sheet: Sound, Ambience, Quality (Auto/High/Medium/Low), Haptics (only with `navigator.vibrate`), Show frame rate, Fullscreen (only with `document.fullscreenEnabled`), Developer row last. `sheet.addRow(element, {wide})` inserts above Developer for tasks 06 to 09. Closes by [x], tap outside, Escape. Backdrop is a sibling of the canvas and covers the screen, so taps never reach the gestures. No canvas frames asked while open; the match keeps running.
- `style.css`: `:root` token block (colours incl. `--you`/`--enemy`, `-rgb` channel triples, type sizes, radii, spacing, `--tap`, `--edge`, duration) and every literal replaced; sheet styles added with tokens only. `#fullscreen` and `#debug-button` rules removed.
- `src/main.js`: removed `addFullscreenButton` and `addDebugButton`; readout hidden unless `showFps` or `?debug` (and not updated while hidden); debug panel opens only with `?debug` or the Developer row; `reloadWithPreset('auto')` forgets the stored preset. `reload()` now sets `debug` only when the panel is open (before it always did, which would have opened the panel after every sheet reload).
- `index.html`: modulepreload for the two new modules. README sections updated.

## Tests
- `tests/settings.test.js`: 8 tests (defaults, write and read back, listener, broken storage, garbage storage, unknown key and wrong type and clamp, throwing listener, quality choice).
- RED: `node --test tests/settings.test.js` -> `ERR_MODULE_NOT_FOUND ... src/ui/settings.js`. GREEN: after the module, `pass 7 fail 0` (8th test added with `qualityPressed`).
- Full suite `npm test`: 653 tests, 652 pass; the one failure is `nav.test.js` "base to base is found quickly" (timing, pre-existing, nav untouched).

## Verification
- Token refactor: dumped computed styles (colour, radius, padding, margin, gap, font, position, size, shadow, opacity, z-index, ...) of every element in the sandbox match screen and the online lobby/match, with the end card forced visible, before and after the `style.css` change at the same server state: byte-identical.
- In headless Chrome (eval): first visit has `#hud` hidden, no debug panel, no `#fullscreen`; sheet opens; element at the bottom-right corner is the backdrop; Escape, tap outside and [x] close it; the frame-rate switch shows the readout and stores `{"showFps":true}`; the slider stores `sound`; a fresh store instance and a freshly loaded page (iframe) show the stored values (readout on, slider 0.3, switches right). Chrome's profile did not keep localStorage across two screenshot runs (killed before flush), so reload persistence was checked in-page instead.
- Quality High/Medium/Low via the sheet in an iframe: `?preset` not left in the URL, `tanky.preset` = low, `view` kept (`100.0,100.0,150.0`), no panel after the reload, pressed button = Low. Auto removed the stored preset and `?preset`.
- `?debug`: panel open, readout on (`after-debug-phone.png`).

## Screenshots (`task-01-shots/`, phone 844x390 unless named)
before/after: Play card (phone, laptop), match HUD (`bot=now`, Play clicked), end card (sandbox, `?debug` for hooks, panel closed). After: no readout, menu button (three bars) instead of the gear, no fullscreen button; everything else as before. Also `after-sheet-phone`, `after-sheet-laptop` (two columns, fits 390 px high without scrolling), `after-debug-phone`. The before end card has the readout and fullscreen button because `?debug` is needed for the hooks; the after end card was shot the same way, so it keeps the readout.

## Self-review
- Haptics row shows in desktop Chrome with touch emulation (it has `navigator.vibrate`); real Safari iPhone hides it.
- Developer row text is "Show panel" / "Hide panel" and closes the sheet; the panel overlaps nothing but the left column.
- Sandbox/online match: `window.tanky` still only with `?debug`, so a panel opened from the sheet has no console hook; intended.

## Concerns / owner to judge
- The menu icon (three bars) and the sheet look are a first pass; task 11 restyles via tokens.
- Spacing tokens cover only values that repeat (4, 6, 8, 12, 18, 24); odd one-off paddings (3, 7, 10, 20, 26) stay literal.
- Cross-tab: the store reads storage once at load; a change in another tab shows after a reload.
