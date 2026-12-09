# Task 11: Interface kit and reskin

## Built
- **One token block**: `style.css`, the single `:root` at the top (after the four `@font-face` rules). Colours, type, radii, spacing, `--tap`, motion and the few layout sizes that several rules share. Values from `art/BRAND.md`: glass `rgba(13, 14, 17, 0.92)`, on-glass `#f2f2ec`, lime `#c8f03c`, alert `#ff5c8a`, radii 16 / 24 / 14 / 999, one enter of 200 ms ease-out. The old names that `src/admin` still uses (`--ink`, `--panel-rgb`, `--font-ui`, …) are kept as aliases of the new tokens, so the tuning page follows without its own edit.
- **Shared rules, not copies**: each component is one `:is(…)` rule over the real selectors plus a `.kit-*` twin (panel, card, bubble, pill, primary button, tile, switch, slider, sticker, title, label, number). States are the real ones (`:active`, `:disabled`, `[aria-pressed]`, `:focus-visible`) plus `.is-pressed / .is-selected / .is-disabled / .is-focus` so `?kit` can show them still.
- **Fonts**: Rubik Dirt (display, capitals, 20 px and up), Caveat Brush (the hand: tagline, sticker, "Stay tuned."), Nunito (words, 700 / 800), Space Mono Bold (numbers). Self-hosted WOFF2 subsets in `assets/fonts/` (242 KB in all), `font-display: swap`, Rubik Dirt and Nunito preloaded in `index.html`, licences beside them and in `art/sources/README.md`. `server/static.js` serves `.woff2`.
- **Icons**: `src/ui/icons.js`, one module, inline SVG, one stroke weight, `currentColor`: menu, close, check, fullscreen, sound, clock, light tank, heavy tank, plateau, alert, lock, rotate. They replace the text glyphs (×, ✕, ✓, ✗, the gear characters) in the settings sheet, How to play, the build menu, placement and the money counter.
- **`?kit`**: `src/ui/kit.js`. Tokens, type, icons, every button state, and 844 x 390 stages built from the game's own modules with made-up data over a light and a dark photo of the island: match bar (full, last minute, turn line), money, hints, edge markers, HQ and Workshop menus (affordable, short of money, locked, queued, with a note), placement buttons, context buttons, every lobby state, the three end cards, the settings sheet, How to play, loading, loading error, rotate, the note, the message, the test flag.
- **Voice**: the strings BRAND.md's table names and that exist today: "Enter the arena", "Tuning in…", "Finding you an opponent… the crowd is restless.", "On air", "Building the arena…", "A winner!", "Knocked out", "Nobody wins tonight", "Stay tuned.", "Turn your phone sideways. The arena is wide.", and the tagline "The island is the arena." with the sticker "live from the arena" on the start card. `tests/play_overlay.test.js` and `tests/match_hud.test.js` were updated on purpose; `tests/copy.test.js` is green.
- **Motion**: one enter (`kit-enter`, 200 ms ease-out) for panels, cards, bubbles and hints; pressed states have no transition, so they answer in the frame of the touch; one global `prefers-reduced-motion` block turns every animation and transition off.

## Screens against the issue
| Asked | Where | Shots (`task-11-shots/`, phone 844 x 390 and laptop 1600 x 900) |
|---|---|---|
| Match bar: clock, both sides' health, force pips, last minute, words line | `#match-hud` | 01, 12 |
| Money and unit count | `#money` | 01 |
| Buy / build panel, Workshop, turrets, upgrade, queue, notes, `.menu-close` (issue comments: stories 09, 18, #31) | `#build-menu` | 02, 03 |
| Placement: hex overlay, confirm and cancel | `.place-*`, hexes in WebGL | 04 |
| Context buttons: Automatic, Repair (story 15) | `#unit-options` | 01, 05 |
| Hints and tooltips | `#hint`, `#build-hint`, menu notes | 01, 02, 04, 05 |
| Edge markers | `.edge-marker` | 01 |
| End card: win, lose, draw, with the base-kill reasons | `#match-end` | 06, 07, 08 |
| Settings sheet | `#settings-sheet` | 09 |
| How to play | `#how-to-play` | 10 |
| Opening banner, side switch, Box | `.match-banner`, `#controls` | 11 |
| Developer panel, frame rate | `#debug-panel`, `#fps` | 13 |
| Loading, loading error | `#loading` | 14, 15 |
| Rotate notice | `#rotate` | 16 |
| Note and message with [Try again] | `#note`, `#message` | 17 |
| Lobby: idle, waiting for an opponent, a match against the computer | `#play-overlay` | 18, 19, 20 (each on a fresh server) |
| Lobby: connecting, idle with the arena choice, joining, moving to the arena, reconnecting, result win, result lose with the rematch asked, result draw | `#play-overlay` | 23 to 30 (the real overlay module set to each state in the live page: these states do not hold still by themselves, so there is no before shot of them) |
| Lobby: a third visitor watching ("On air") | `#play-overlay .play-banner` | in `22-kit` only |
| Tuning page | `src/admin` through the aliases | 21 |
| Every component in every state | `?kit` | 22 |

The selection look of #31 (yellow rings, hatched fills), the hexes and the target ring are drawn in WebGL and were not restyled; their colours are mirrored as tokens (`--select`, `--target`, `--place-ok`, `--place-no`), a test keeps them equal to the code, and the kit shows them. The issue's "plateau bar" and "[All]" do not exist in the game today: the match bar's two health meters and [Box] took their place.

## Contrast and colour blindness: how it was checked
`tests/kit_tokens.test.js` computes it from the token block on every run. The glass is composed over the lightest (`#9c937b`) and the darkest (`#181b16`) ground BRAND.md names, then WCAG 2 contrast is taken against that.

| Text | Over light ground | Over dark ground |
|---|---|---|
| Words on glass | 15.7 | 17.1 |
| Second-rank words on glass | 8.2 | 8.6 |
| Lime on glass | 13.4 | 14.6 |
| Alert pink on glass | 6.0 | 6.5 |
| Primary button (ink on lime; pressed) | 14.7; 10.7 | same |
| Chosen pill, sticker (ink on paper) | 17.2 | same |
| Tile words; dimmed tile; tile label | 12.0; 7.7; 6.7 | 13.5; 8.2; 7.4 |
| Disabled primary; greyed control | 6.1; 7.0 | 6.7; 8.5 |
| Disabled pill (the lowest) | 4.8 | 5.1 |

Marks that are not text (3:1 asked): `--you` 7.6, `--enemy` 4.2, health amber 8.4, a secondary pill's edge 4.3 (light ground, the worse of the two).

The two side colours: CIE76 difference in Lab after the Machado, Oliveira and Fernandes (2009) matrices at full severity. `--you` against `--enemy`: 76 with full colour vision, 54 protanopia, 61 deuteranopia, 85 tritanopia (the test asks 40). Their lightness differs too (L* 70 against 52), and a side is never told by colour alone: your side is always on the left and labelled. Each side against the lime and the selection yellow stays above 28 in every case (the lowest: `--you` against lime with tritanopia; the test asks 25). This is a calculation, not a check with colour-blind players.

## Frame time
In `docs/cost-log.md` (2026-12-09). Phone preset, a running sandbox fight with the whole HUD on screen: frame interval median 16.70 ms / p95 16.70 ms before, 16.70 / 16.70-16.80 after (vsync-bound both times); WebGL render 4.10-4.23 ms before, 3.82-4.10 ms after. No `backdrop-filter` anywhere. Headless Chrome on the Mac with phone emulation, not a real phone.

## Tests
`npm test`: 1316 pass, 0 fail (after the second merge of main, dbfcef6). `tests/kit_tokens.test.js` (new, 7 tests): no literal colour, radius or font family outside the token block; the brand's values; fonts self-hosted with swap and the files exist; WebGL marks mirrored; contrast; colour blindness; icons; the kit's stages repeat the short-screen rules. Updated on purpose: `tests/play_overlay.test.js`, `tests/match_hud.test.js` (new strings), `tests/server_static.test.js` (`.woff2`, the SVG marks).

## Decisions for the owner
1. **Factions stay paused.** Side colours remain `--you` / `--enemy`; the labels stay You / Enemy, Green / Red, West / East; BRAND.md's team colours and names are not wired.
2. **WOFF2 subsets**, not BRAND.md's "copy the TTFs": the issue asks for subsets. Rubik Dirt holds capitals, digits and punctuation only (it is set in capitals everywhere).
3. **[Enter the arena]** is the online button; **[Play the computer]** keeps its plain name so the two cannot be mixed up.
4. **One exclamation mark a screen**: "A winner!" has it, so the button stays "Rematch". No sticker on the end card.
5. **Rows of BRAND.md's table that have nothing to hang on yet** (plateau, points, the podium) were skipped. The base-kill reasons kept their facts and got a light voice: "What a finish.", "That's the show.", "The show was stopped."
6. **Selected is a white fill; lime is kept** for the primary button, "live" marks, a switch that is on and "ready". The last minute turns the clock alert pink, with the words line beside it.
7. **A locked buy tile and a build card with a note hide the price and picture**, so the reason is the one thing to read.
8. **The hint bubble carries the Host's eye** as its mark.
9. **Developer tools** (frame rate, debug panel) use a system monospace (`--font-dev`); the tuning page takes the brand fonts through the aliases.
10. **The box-select rectangle** stays in the side colour.
11. **On a phone** the end card sits under the match bar instead of over it, and How to play shows its seven drawings in two rows of four so nothing scrolls. `?kit`'s stages repeat those short-screen rules (a media query sees the window, not the stage); a test keeps the two in step.
12. **Not done**: a `touchstart` listener for `:active` on old iOS (no game code was touched for it); a check on a real phone in sunlight (the owner's iPhone 16 and OnePlus 7).

## Review round 1
- **Placement line under the confirm button** (shot 04, phone): the line moves to the top (`.hint-top`) while the ghost and its two buttons are in the lower half of the screen, and stays at the bottom otherwise, so the buttons never sit on its words. Checked with the longest name ("Workshop") with the ghost low, in the middle and high. Not changed: with the ghost right under the top edge the two buttons can sit on the match bar, as before.
- **Edge marker on [Automatic]** (shot 01, phone): the options bar (`#options`) is an edge-marker keep-out; `options_bar.update` returns true when it wrote, and the markers measure again on the next frame (sandbox and online).
- **End reasons** now match the win rule: "Their HQ and Workshop are destroyed." / "Your HQ and Workshop are destroyed.", the draw "Both sides lost their HQ and Workshop at the same moment. What a finish.", and the lobby's neutral "A side lost its HQ and Workshop."
- Old strings out of the comments in `src/main.js`, `server/lobby.js`, `src/net/online_game.js`.
- Settings rows: no row has an icon now (the sound and fullscreen icons stay in the module and the kit). The start card's sticker sits 6 px higher on a phone. The token test also reads the `border-*-radius` longhands.
- `task-11-shots/review-1-before-after.jpg`: the fixed spots at 844 x 390.

## Screenshots
`task-11-shots/`: the after state of every screen at both sizes (JPEG), `22-kit-*` the kit page (laptop 1760 wide in two columns, and at 844 wide), and `contact-sheet.jpg`: before (main 06d0e28) and after side by side. Two things the laptop shots caught and that were fixed: the lobby's draw title ran out of its card at 44 px (it wraps now), and How to play scrolled on a phone.
