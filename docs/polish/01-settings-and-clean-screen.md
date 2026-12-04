# 01 Settings and a clean player screen

**Model:** Sonnet 5.5. Bounded interface work in one layer with a clear specification.

**Story:** As a player, I want a screen without developer readouts and one place for my settings, so that the game looks finished and I can turn sound, haptics and quality up or down.

**Read first:** `docs/polish/README.md` (constraints and shared contracts), `src/main.js` (the frame-rate readout `#hud`, `addDebugButton`, `addFullscreenButton`, the preset handling around `PRESET_KEY`), `src/ui/debug_panel.js`, `style.css`.

## Today

- The readout "58 fps 17.2 ms · 1.5x · medium" is always at the top right, and a gear button at the top left opens the debug panel.
- The quality preset can only be changed in the debug panel or with `?preset=`.
- Colours, radii and sizes are written out literally all through `style.css`.

## Scope

1. **Style tokens.** Add a `:root` block at the top of `style.css` with custom properties for the colours, radii, spacing, type sizes and durations in use, and replace the literal values with them. This is a refactor: the screen must look the same afterwards. Keep `--you` and `--enemy`.
2. **Settings store** `src/ui/settings.js`, as described under "Shared contracts" in the README. Pure logic with the storage passed in, so Node can test it. Storage that is missing or throws must fall back to the defaults without an error.
3. **Menu button and settings sheet** `src/ui/settings_sheet.js`. The gear at the top left becomes the menu button for players. The sheet has:
   - Sound and Ambience sliders (they only store the value; task 02 reads it);
   - a Haptics switch, hidden where `navigator.vibrate` does not exist;
   - Quality: Auto, High, Medium, Low, using the existing preset mechanism (a change reloads the page at the same camera view, as the debug panel does);
   - a "Show frame rate" switch;
   - a Fullscreen row where the browser supports it, replacing the separate `#fullscreen` button;
   - room for rows that later tasks add (How to play, Leave match).
   The sheet closes with a close button, a tap outside it and Escape. The match keeps running while it is open.
4. **Developer readouts.** The frame-rate readout is hidden unless the "Show frame rate" setting is on or the address has `?debug`. The debug panel opens only with `?debug`, or from a "Developer" row at the bottom of the sheet. Phone performance reports depend on the readout, so it must stay easy to turn on from a phone.

## Acceptance criteria

- [ ] On a first visit the screen shows no frame-rate readout and no debug panel.
- [ ] Every setting survives a reload, and a browser that refuses storage still runs with the defaults.
- [ ] Changing the quality in the sheet has the same effect as the debug panel's preset buttons.
- [ ] `?debug` behaves as before: the panel opens at load and the readout is on.
- [ ] Before and after screenshots of the Play card, the match HUD and the end screen are the same apart from the removed readout and the menu button.
- [ ] Taps on the sheet never reach the map behind it.
- [ ] Node tests cover the settings store: defaults, a write, a change listener, broken storage, and an unknown key.

**Depends on:** nothing. Tasks 02, 06, 07, 08 and 09 build on the store, the tokens and the sheet.
