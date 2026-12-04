# 09 Loading progress

**Model:** Sonnet 5.5. A bounded change in the loader with a pure progress model.

**Story:** As a player, I want to see how far the game has loaded, so that a slow first load does not look like a broken page.

**Read first:** `docs/polish/README.md`, `src/level/load_level.js`, `src/main.js` (the order in which the level, the textures and the models are loaded, and `showMessage`), `src/render/props_view.js` and `src/render/textures.js` (what they fetch), `src/net/online_game.js` (the reload to another island with "Loading the island…"), `server/static.js`.

## Today

- A phone's first load fetches about 50 MB of level files, textures and models. Over slow Wi-Fi that takes minutes.
- The page shows nothing until the island appears, and a move to another island shows only "Loading the island…".
- The loader reports no progress.

## Scope

1. **Progress model** `src/level/load_progress.js`, pure: a list of the files to fetch with their sizes, bytes received per file, and from that one fraction that only goes up. Node tests.
2. **Sizes up front.** The level folder gets a list of its files with their sizes so the total is known before the first byte: have the server compute it at start and serve it, or write it with a Node script next to the level files. Do not run the Blender level build for it. Shared assets (models, textures) get the same. Choose the simpler one and say why in the report; the page must still load when the list is missing (`?sandbox` behind a plain file server), then without a known total.
3. **Byte progress.** Fetch the large files through a helper that reads the response stream and reports bytes as they arrive. Files served from the browser cache finish at once.
4. **The loading screen.** From the first moment of the page: the game's title, a progress bar, and a line that says what is loading in plain words ("Loading the island", "Loading trees and rocks", "Preparing the ground"). When the fraction reaches 1 the screen fades into the island. A later visit with a warm cache shows it for well under a second or not at all.
5. **A stalled load.** If no bytes arrive for 15 s, the line says "Still loading: the connection is slow". A failed file shows the existing error message with a [Try again] button that reloads.
6. **Moving to another island** uses the same screen in place of the bare text.

## Constraints

- The title and bar must be in `index.html` and `style.css` themselves, so they show before any script has loaded.
- Use the style tokens; task 11 restyles the screen and task 13 turns it into the start screen's entrance.
- The work between "all bytes in" and "first frame" (decoding, building meshes) can take seconds on a phone. Give it a share of the bar or its own line, so the bar does not sit at 100 % doing nothing.

## Acceptance criteria

- [ ] With a cold cache and the network throttled, the bar moves steadily from the first second to the island's first frame and never goes backwards.
- [ ] With a warm cache the loading screen does not flash for longer than a blink.
- [ ] A missing level file shows the error and [Try again], not an endless bar.
- [ ] The move to the match's island shows the same screen and still keeps the player's seat.
- [ ] Node tests cover the progress model: totals, partial files, cached files, a file bigger than announced.
- [ ] Screenshots at 0 %, about 50 % and the stalled state, at phone and laptop size.

**Depends on:** 01 (tokens).
