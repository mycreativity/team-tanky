# Polish tasks

Written on 4 December 2026. Fourteen tasks that take the game from a working test page to something that looks, sounds and reads like a finished game. Each task is one file in this folder and can be handed to one agent.

## Where the game stands

- The island, the tanks, combat effects, the online duel, the computer opponent and the level choice work.
- There is no sound at all, and no haptics.
- The interface is a test shell: a text title in the system font, one card with [Play] and three size buttons, a frame-rate readout and a debug gear that are always on screen.
- Nothing explains the controls, and nothing tells you what happens off screen.
- There is no logo, no app icon and no loading progress. The first load on a phone is about 50 MB.

## The tasks

| # | Task | Area | Depends on | Model |
|---|---|---|---|---|
| 01 | [Settings and a clean player screen](01-settings-and-clean-screen.md) | UX | none | Sonnet 5.5 |
| 02 | [Audio engine](02-audio-engine.md) | Sound | 01 | Opus 5.5 |
| 03 | [Combat sounds and the sound board](03-combat-sounds.md) | Sound | 02 | Opus 5.5 |
| 04 | [Ambience and tank engines](04-ambience-and-engines.md) | Sound | 03 | Sonnet 5.5 |
| 05 | [Interface sounds and haptics](05-interface-sounds-and-haptics.md) | Sound | 03 | Sonnet 5.5 |
| 06 | [First-match hints and How to play](06-first-match-hints.md) | UX | 01 | Sonnet 5.5 |
| 07 | [Battle awareness](07-battle-awareness.md) | UX | 01 | Opus 5.5 |
| 08 | [Match start and end moments](08-match-moments.md) | UX | 01, 07 | Opus 5.5 |
| 09 | [Loading progress](09-loading-progress.md) | UX | 01 | Sonnet 5.5 |
| 10 | [Brand directions](10-brand-directions.md) | Branding | none; ends with an owner decision | Fable 5.2 |
| 11 | [Interface kit and reskin](11-interface-kit.md) | Branding | 10, and best after 06 to 09 | Fable 5.2 |
| 12 | [App identity](12-app-identity.md) | Branding | 10 | Sonnet 5.5 |
| 13 | [Start screen and island choice](13-start-screen.md) | Navigation | 09, 11 | Opus 5.5 |
| 14 | [Phone pass and consistency review](14-phone-pass.md) | All | all others | Fable 5.2 |

### Order

1. Start 01 and 10 together. Task 10 stops for the owner's choice, so it should run early.
2. After 01: the sound chain (02, then 03, then 04 and 05 together) and the UX tasks can run side by side. Among the UX tasks, 06, 07 and 09 can run together; 08 comes after 07, because both change `src/ui/match_hud.js`. All of them also meet in `style.css`, `src/ui/play_overlay.js` (06, 08, 09) and the wiring in `src/main.js`, `src/net/online_game.js` and `src/net/online_view.js`, so merge them one at a time.
3. After the owner chose in task 10: 11 and 12.
4. Then 13, and 14 last.

### Why these models

The model column is a judgement by the kind of work, not a measurement.

- **Fable 5.2** for tasks where taste and judgement decide the result and the brief cannot spell it out: the brand directions, the reskin of every screen, and the final review across everything.
- **Opus 5.5** for tasks that cross several layers (rules, protocol, page) or need new architecture with phone constraints: the audio engine, sourcing and judging sounds, battle awareness, the match moments, the start screen.
- **Sonnet 5.5** for well-bounded work in one layer with a clear specification.
- **Haiku 5.5** fits none of these as a whole: even the smallest (task 12) has to render icons without a build tool. It is a good choice for mechanical follow-ups inside a task, such as replacing literal colours with tokens.

## Constraints for every task

- **No build step, no new dependencies.** The browser loads the files as they are. Three.js stays at r160 from `vendor/`. The server's only dependency stays `ws`.
- **Layers.** `src/sim/`, `src/world/` and `src/net/` (except `client.js` and `online_game.js`) stay pure JavaScript: no DOM, no Three.js, importable by Node tests. New logic goes in a pure module with Node tests; the DOM or Web Audio part stays a thin layer over it, as `src/ui/match_hud.js` and `src/ui/play_overlay.js` do.
- **Language.** Everything on disk and all text on screen is English.
- **The look.** `art/LOOK_AND_FEEL.md` rules: serious, but a game; stylised realism. No cartoon effects, no comic flashes, no bouncing or elastic interface motion, no emoji in the interface.
- **Phones first.** Landscape, thumb-sized targets (at least 44 CSS px), inside the safe area. At least 30 frames a second on the owner's phones (an iPhone 16 and a OnePlus 7). The page draws the canvas only when something changes; interface motion must be CSS or DOM and must not force canvas frames. Per frame, allocate nothing and write the DOM only when a shown value changes.
- **Decisions that stay as they are.** The computer opponent is not announced to the player. The first player to tap Play or Rematch chooses the island. The zoom limits per device. The match rules in `src/sim/rules.js`.
- **Served files.** The server serves only `index.html`, `style.css`, `version.txt` and the folders `src/`, `vendor/`, `assets/` and `levels/` (`server/static.js`). New files the browser needs go in `assets/` or `src/`, or the task extends that list and its tests.
- **Third-party material** (sounds, fonts): CC0 or an open licence that allows redistribution without attribution on screen. Record each file with its source URL, author and licence in `art/sources/README.md`. The owner approved CC0 sources for models; for sound and fonts this is the builder's proposal, and the owner confirms it when reviewing the task.
- **Levels are not rebuilt.** Do not run the Blender level builds (`levels/*/build.py`) and do not change the exported level files: the owner adjusts levels, and those edits must survive. Anything a task needs per level (a file list, a picture) comes from a Node script or the server and is stored next to the level files without touching them.
- **Tests and checks.** `npm test` must pass. A task that changes what is on screen adds screenshots at a phone size in landscape (`--phone`: 844 x 390) and at a laptop size. Check the picture; if it is empty or black, ask the owner for a screenshot instead of guessing.
- **Taking screenshots.** `tools/screenshot.sh "<query>" <out.png> [width,height]` (options in the header of `tools/screenshot.mjs`) takes the picture once the page is ready. Give the query without a leading `?` (`"sandbox&level=island_02"`); it can only shoot the game's own page. Task 10's file lists the sandbox hooks that reach a firefight and the end card. To reach a later state, use `--eval "<js>"`, which runs after ready and before the picture; with `?debug` the page exposes `window.tanky`. A task whose states cannot be reached that way (an end card, a hint, an edge marker) adds a small hook under `window.tanky` for it. Lobby and match states need the game server (`PORT=8080 node server/main.js`, with `?bot=now` for a match), not `python3 -m http.server`; the sandbox (`?sandbox`) needs no server.
- **Reports and screenshots.** Each task ends with a report at `.superpowers/sdd/2026-12-04-polish/task-NN-report.md` (what was built, what was measured, what the owner must judge) and its screenshots in `.superpowers/sdd/2026-12-04-polish/task-NN-shots/`, copied there from the git-ignored `shots/`. Both are committed.
- **Git.** Work on a branch from `feat/eiland-wereld`. Do not push unless the owner asks.
- **Documentation.** Update the README section that describes what the task changed.

## Shared contracts

Tasks that run side by side meet at these points. Task 01 creates them.

- **Settings store:** `src/ui/settings.js`. One object in `localStorage['tanky.settings']`, read and written through `getSetting(key)`, `setSetting(key, value)` and `onSettingChange(listener)`. Keys: `sound` (0 to 1, default 0.8), `ambience` (0 to 1, default 0.6), `haptics` (boolean, default true), `showFps` (boolean, default false), `hints` (boolean, default true). The quality preset keeps its own key, `tanky.preset`.
- **Style tokens:** a `:root` block at the top of `style.css` with custom properties for colours, radii, spacing, type sizes and durations. Every task after 01 styles new interface with these tokens only, never with literal colours, so task 11 can restyle everything in one place.
- **Menu button:** one button in the top left corner opens the settings sheet. Later tasks add rows to that sheet; they do not add new corner buttons.

## Not in this set

- **Music.** A menu theme and battle music need a composer or a licensed source that the owner chooses by ear. The audio engine of task 02 leaves a channel for it.
- **A minimap.** Task 07 covers awareness with edge markers first; a minimap is worth considering after playing with those.
- **New game content** (money, buying, bases, fog of war). That is the gameplay plan's work, not polish.
