# Task 07 report: Battle awareness

Branch `feat/polish`. Commits: `15bdea2` (feature), plus a follow-up commit (markers start over on an online new match; report and shots).

## What was built

- **Force count** (`src/ui/force_count.js`, wired in `src/ui/match_hud.js`). It sits between each side's label and its end of the plateau bar: `You ●●●⬤⬤ [bar] ⬤⬤●●● Enemy`. There is one pip per tank in `RULES.duelStart` (3 light, 2 heavy). A light tank's pip is 6 px and a heavy's is 9 px, and heavies sit next to the bar. Pips are in the side's colour (the HUD's `--you` / `--enemy`, which follow the side). A lost tank's pip dims to 0.22 opacity over `--dur-loss` (0.8 s), so nothing shifts. The count comes from the live tanks on every frame (`forceCountInto`), never from events, so start, losses and reconnects all take the same path. The DOM is written only when a side's live count of a kind changes. Kind is shown by size, not shape, because BRAND.md reserves pip shape for the team. The HUD extension is one `units` argument plus two inserted elements, so task 08 can extend `match_hud.js` around it.
- **Pure core** (`src/ui/awareness.js`): `createAwareness().update(input)` returns the markers for this frame, merged and capped. It also exports `edgePoint`, `slideClear`, `glideAt`, `clipInto` and `inView`.
  - Sources, most urgent first:
    - `hit`: your live tank hit in the last 4 s. The marker follows the tank and pulses once per hit.
    - `lost`: your tank destroyed. The marker stays where it died for 5 s.
    - `plateau`: the enemy holds it (`capture.owner`), or its end of the bar moved in the last 1.2 s. The hold stops online flicker between 15 Hz snapshots.
    - `selected`: your selected tanks.
  - One source per tank: under fire beats selected. Enemy tanks never give a source, so this is not a radar.
  - Markers closer than 44 px merge (any kinds). The most urgent kind shows, with the count of its tanks. At most 5 show.
  - Nothing is allocated per frame. Fixed pools hold sources, tank records, loss spots, markers and ring spans, and `source()` is a hoisted function, not a per-frame closure.
- **View** (`src/ui/edge_markers.js`, `#edge-markers` in `style.css`):
  - Five pooled `<button>`s, each a 44 px target with a 22 px glass pill: a dot, plus a count when more than one.
  - Marker styles:
    - hit: filled `--danger` dot with a red outline.
    - lost: a red ring.
    - plateau: a diamond in the enemy colour.
    - selected: a dot in your colour, on a fainter pill.
  - The layer is inset by `max(--edge-s, safe-area)` in CSS.
  - Writes happen only on change: the transform when the whole-pixel position changes, then kind, count and aria-label.
  - The pulse swaps between two identical keyframes (`data-pulse` a/b), so no reflow is needed to restart it. A shown-again slot drops its old pulse.
- **Wiring** (`src/main.js`, `src/net/online_game.js`):
  - One `markFrame()` per drawn frame, after `play.frame`. Both `play` objects expose `units`, `events`, `capture` and `markSide`; `markSide` is null outside a running match or once there is a result, so the markers clear on the result frame.
  - The view-projection matrix goes into a preallocated `Matrix4`.
  - The glide eases the focus out over 0.4 s with a cubic ease and no overshoot. `continuous()` includes the glide, and a pan or zoom stops it.
  - The model resets when [Rematch] is tapped, when the sandbox side changes (it sees the side change itself), and when an online frame begins a new match.
- **Debug hook** (`?debug`): `tanky.awareness.inject(kind, x, z, seconds)`, `tanky.awareness.glideTo(x, z)` and `tanky.awareness.model`.

### Deviation from the brief: no ground rectangle

The brief says the core takes "the camera's view rectangle on the ground". It takes the **view-projection matrix** instead, for two reasons:

- The ground in view is a trapezoid, so a rectangle would call off-screen tanks in the lower corners "in view".
- On the widest phone view, the camera plane cuts the island, so some points sit behind the camera.

The in-view test uses clip space. Edge placement uses the undivided clip x and y. In front of the camera they give the same direction as on screen; behind it, dividing by a negative w would mirror the point to the wrong edge. A Node test covers this.

### Keep-outs

The keep-outs are `#match-hud`, `#menu-button`, `#select-all`, `#side-switch` and `#hud` (the frame-rate line).

- They are read on resize or orientation change. The match HUD is re-read while its rect is still empty. The frame-rate line is re-read when its text length changes, which happens rarely.
- A marker on a keep-out slides along the ring to the nearest free spot.
- `#hint` is not a keep-out. The ring runs 30 px from the edges, and the hint sits 68 px or more above the bottom, or under the HUD at the top centre, so they do not meet. The screenshots show both together.

## Tests and TDD evidence

- **RED:** I wrote `tests/awareness.test.js` and `tests/force_count.test.js` and ran them against empty modules. Both failed: `SyntaxError: The requested module '../src/ui/awareness.js' does not provide an export named 'HIT_LINGER'`, and the same for `forceCount`. Honest note: I wrote the core first and stubbed it out for the RED run. It was not test-first line by line.
- **First GREEN run:** four failures.
  - **Real bug:** a point exactly on the ring's corner under the menu button was treated as free, because spans meeting at s = 0/P were not joined. The fix tests both sides of the point (`blockedAt`).
  - Three were mistakes in the tests' own sequences: a loss spot still lingering, the plateau "taking" hold carrying over, and a float bound in the glide test.
- **GREEN:** 17 new tests pass. They cover:
  - edge position for each side and each corner of the screen;
  - points behind the camera;
  - sliding off the HUD, a corner button and [All], and the all-blocked case;
  - a hit giving a marker in its frame, pulsing once and expiring 4 s after the last hit;
  - no marker for hits in view, on an enemy or on a wreck;
  - three close hits merging to one marker with a count of 3;
  - the cap and priority;
  - loss linger;
  - plateau held, taking, held by you, in view, and from side 1;
  - selected markers, with alert beating selected;
  - side null and side change;
  - glide easing;
  - force count at the start, after a loss, and after a reconnect through `createOnlineView().applyFull` with a mid-match full state.
- **Full suite:** `npm test` gave 745 tests, 745 passing (the baseline was 728). The timing test in `nav.test.js` passed this run.

## Browser checks (headless Chrome, `tools/screenshot.sh`)

Port 8080 was taken by another program on this Mac, so I used `PORT=8093` (static) and `PORT=8094` (game server). All of them are stopped (killed by PID).

- **A real hit is marked in the same frame.** In the sandbox, `fight()` ran at the plateau (558, 300) with the camera on the west base (160, 299). A `play.onEvents` spy read the marker DOM in a microtask after each `render()` that carried a hit on a side-0 tank. Every hit already had its marker: `hit translate(806px, 180px)` at the right edge, toward the fight, and two close tanks merged to `hit2`. The pulse attribute alternated a, b, a, b, once per hit.
- **A tap glides and does not order.** I dispatched pointerdown, pointerup and click at a marker's centre. `elementFromPoint` gave the marker's pill, not the canvas. The focus went from (160, 299) to (548, 300) after 0.8 s, and the sandbox's `tap` (the map's tap path) was called 0 times.
- **Online `?bot=now`:** the HUD read "Your tanks: 3 light, 2 heavy" and "Enemy tanks: 3 light, 2 heavy" at the start. Injected markers showed on the left and bottom edges.
- **Reconnect:** this is covered in Node through the online view's full state. I did not run a browser reload in the middle of a match.

## Screenshots (`task-07-shots/`)

- `t07-edges-phone.png` / `t07-edges-laptop.png`: markers on every edge.
  - Right: hit.
  - Top right: three hits merged with a "3". On the phone it slid down past the frame-rate line.
  - Left: lost (ring).
  - Top: plateau diamond, slid clear of the HUD.
  - Bottom: selected (blue dot), below the hint line and clear of [All] and West/East.
  - The pips read clearly at both sizes.
- `t07-fight-markers-phone.png` / `-laptop.png`: a real firefight off screen. Two of your tanks lost show as one ring with a "2" on the right edge. The force count has dimmed pips on both sides.
- `t07-fight-phone.png`: after a tap on the marker the camera is at the fight. No markers show, because everything is in view, and the dimmed pips are visible.
- `t07-online-phone.png`: online against the bot, with the full count at the start and two markers.

## Frame cost (recorded in `docs/cost-log.md`)

Measured with `--phone`, `preset=medium`, DPR 3, five markers on screen.

- The median rAF interval was 33.3 ms with five markers and 33.3 ms without. Headless, the frame is GPU-bound.
- The core update with five out-of-view sources, ten tanks and three keep-outs costs 12.3 µs per call.
- The DOM is written only on change, and nothing is allocated per frame.
- These are headless Mac figures, not real-phone ones.

## Self-review

- The sandbox `frame` and the online `frame` still allocate in older code (`new Set`, `filter`). That is not mine. My additions allocate nothing per frame. The one exception is the `for...of` loops over arrays in the core; V8 optimises these and they are not closures.
- The global button click cue (task 05) also plays for marker taps. I kept it, as an acknowledgement of the tap.
- A merged marker uses its most urgent member's position on the ring. Its glide target is the middle of the members of its own kind.
- `inject` sources are cleared by a side change, the same as real sources.

## Concerns / what the owner must judge

1. **Look and amount:**
   - whether the pulse (a single 1.3x-to-1 shrink with a red flash, 0.6 s) is calm enough;
   - whether the faint lost pip (0.22 opacity) reads on the phone;
   - whether the selected-tank markers are useful or too much.
2. **Linger times:** 4 s after the last hit, 5 s for a loss, and a 1.2 s hold for "taking the plateau". These are builder's choices.
3. **Cross-kind merge:** when markers of different kinds would overlap, only the most urgent shows. For example, a selected group next to a fight shows as the alert only.
4. **Real phone frame time** (iPhone 16, OnePlus 7) still needs a check by hand. The cost log figures are headless.
5. **Task 11:** pip shape per team and the glass, lime and glow styling are left for the reskin. The tokens used are `--danger`, `--you`, `--enemy` and `--panel-rgb`, plus the new `--dur-pulse` and `--dur-loss`.
