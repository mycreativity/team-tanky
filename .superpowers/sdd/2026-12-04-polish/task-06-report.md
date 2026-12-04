# Task 06: First-match hints and How to play (report)

Branch `feat/polish`.

## Built
- `src/ui/hints.js` (pure): hint table, priority order, once-only bookkeeping, per-match latches, shown-time limits, reset. Also `enemyInView` and `captureMoved`.
- `src/ui/hints_view.js`: the line (`#hint`, CSS fade only, no taps), seen list in `localStorage['tanky.hints.seen']`, moves to the top while a selected tank would be under it.
- `src/ui/how_to_play.js`: the card (six inline-SVG drawings) and the two settings rows ("How to play", "Show hints again").
- Wiring: `main.js` (creates both, passes `hints` to sandbox and online, per-frame avoid check, `tanky.hints` / `tanky.howToPlay` with `?debug`), `online_game.js` and the sandbox (events from taps, [All], refusals; `hintFrame` once per frame, skipped when every hint is seen), `play_overlay.js` ([How to play] text button on the Play card), `settings_sheet.js` (`onOpen`), `selection.js` (`count()`, `idAt(i)`: no allocation per frame), `style.css` (`--dur-fade` token, hint and card styles, tokens only).

## Hint rules and texts (verbatim from the task)
Priority order: noRoute, select, move, attack, plateau, tips. One at a time.
| id | text | shown when | ends when | gives up after |
|---|---|---|---|---|
| select | Tap one of your tanks to select it | match start, nothing selected | a tank is selected | 30 s shown |
| move | Tap the ground to send it there | something selected | a move order (an attack order also ends it) | 20 s |
| attack | Tap an enemy to attack it | an enemy came into view (kept for the match) and something is selected | an attack order | 20 s |
| plateau | Hold the plateau in the middle to win on time | capture bar first moved, or match time >= 120 s | time | 8 s |
| tips | [All] selects every tank; a double tap selects one kind | third single selection of the match | time | 8 s |
| noRoute | No route there | first refused order (red ring); over any other hint | time | 4 s |
"Shown time" counts only while visible; a gap over 250 ms between frames counts as 250 ms. A timed-out hint counts as seen. Seen is per device; `start()` (a match this player plays) resets only per-match counters. A watcher (third visitor, lobby, end card) never starts it. The `hints` setting off shows nothing.

## How to play
Title + goal line ("Destroy every enemy tank, or hold the plateau when time runs out."), six cells: Select, Move, Attack, Rings (pale / amber / red), The plateau (bar), Many tanks ([All], double tap). Reachable from the sheet row and the Play card. Fits 844x390 (panel 321/321 px, no scroll; also 667x375). Closes by [x], tap outside, Escape. "Show hints again": switch is on while `hints` is on and hints remain unseen; tap when on = hints off, tap when off = on and seen list cleared (checked in browser: seen `["select"]` -> after on-tap `[]`, remaining 6).

## Tests / TDD
RED: `node --test tests/hints.test.js` -> `ERR_MODULE_NOT_FOUND src/ui/hints.js`. GREEN: 16 pass (order, instant removal, attack gating, once-only across matches, stored list, time-out, hidden-tab gap, plateau both triggers, tips after third single, red ring once and preemption, reset, setting off / no match, per-match counters, text length, helpers). Plus 1 selection test. `npm test`: 727 tests, 726 pass; the one failure is the known timing test `base to base is found quickly`.
Browser: online `?bot=now`, Play clicked: hint "Tap one of your tanks to select it" with lobby `playing`; sandbox steps via hooks.

## Screenshots (`task-06-shots/`, phone 844x390 and laptop)
1-select, 2-move, 3-attack, 4-plateau, 5-tips, 6-noroute (red line under it), 7-howto, 8-sheet (rows), 9-avoid (hint at top under the clock because selected tanks are at the bottom centre), 10-playcard-phone, 11-online-phone. Looked at: 2, 3 (laptop), 6, 7, 8, 9, 10 phone. Hints are readable, clear of buttons; drawings are simple but legible; ring ellipses and tap marks overlap the tanks a bit.

## Concerns / owner to judge
- Two texts are longer than "about 45 characters": plateau hint 46, tips hint 56 (verbatim from the task). They fit one line on 844 wide.
- BRAND.md's table has no hint strings, so wording stays plain ("plateau", "tank"); the brand's Podium / unit wording is for task 11. No exclamation marks used.
- No sound on a hint: no existing cue fits ("button" is a tap sound); none added.
- Hint position: bottom centre as specified; flips to top only when a selected tank's centre is within 40 px of its box (a thumb can still cover it; it catches no taps).
- Watching/"in view" is a distance test against the shadow view radius (rough circle), not the exact frustum.
- The sheet now has two more rows and fills 390 px nearly; it scrolls if needed (already allowed).
- Drawings and spacing are a first pass; task 11 restyles via classes `.htp-*`.
