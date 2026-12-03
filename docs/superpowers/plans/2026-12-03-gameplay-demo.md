# Gameplay Demo (milestones 1 and 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Two players can play a tank duel on `island_01` from their phones, against each other over the home Wi-Fi. A server on jarvis runs the rules.

**Architecture:** The rules are pure JavaScript in `src/sim/`:
- many tanks, driving, avoiding each other, combat, capture and winning;
- no DOM and no Three.js;
- they run in the browser for `?sandbox` and in a Node server for online play.

The server is one Node 26 process in the existing Coolify app:
- it serves the static files in place of nginx;
- it runs the match at 30 steps per second;
- it sends JSON snapshots about 15 times a second over a WebSocket.

The phones draw 100 ms in the past, interpolating between snapshots, and send orders.

**Tech Stack:**
- Three.js r160 from `vendor/`, ES modules, and no build step for the browser;
- Node 26, `node:test`, and `ws` (exact version pinned) for the server;
- Blender, scripted, for the tank models.

**Spec:** `docs/superpowers/specs/2026-12-03-gameplay-demo-design.md`. Milestone 3 (money, HQ, buying, the unit cap) gets its own plan after milestone 2 has been played.

## Global Constraints

- **Rules code:** pure JS in `src/sim/` and `src/net/`, with no DOM and no Three.js, importable by Node tests and the server.
- **Step and update rates:** `SIM_DT` = 1/30 s. Snapshots go out about 15 times a second, and clients draw 100 ms in the past.
- **Sides:**
  - side 0 is west: the fleet, starting at the base with `kind: 'bay'` (142, 298);
  - side 1 is east: the mountain faction, starting at the base with `kind: 'massif'` (975, 300);
  - the first player to tap Play gets side 0.
- **Starting values** live together in `src/sim/rules.js` (from the spec):

| Value | Light | Heavy |
|---|---|---|
| Health | 100 | 260 |
| Speed | 1.3 × ground speed | 0.8 × ground speed |
| Range | 30 m | 55 m |
| Damage, reload | 15 every 1.5 s | 50 every 3 s |

  Plus:
  - range bonus: +1% per metre the shooter stands above its target, up to +30%;
  - hit chance falls off with distance, and is 40% lower when the target stands among trees;
  - shells fly visibly.
- **Capture:** the `capture` site (558, 300), r 12.5. The bar fills in about 15 s while only one side has tanks in the ring, stands still when both do, and must be emptied before the other side can fill it.
- **Duel (milestone 2):**
  - Each side starts with 3 light and 2 heavy tanks. There is nothing to buy and no unit cap.
  - **Win rules, in order:**
    1. A player wins by destroying all enemy tanks.
    2. At 600 s, the player holding the plateau wins.
    3. Otherwise, the player with the most total tank health left wins.
    4. Otherwise, the match is a draw.
- **Touch controls (owner):**

| Action | Effect |
|---|---|
| Tap your own tank | Selects only that tank. |
| Tap the selected tank again | Clears the selection. |
| Tap ground | The selected tanks drive there. |
| Tap an enemy | The selected tanks attack it. |
| Double-tap your own tank | Selects all your tanks of that kind on screen. |
| [All] | Selects all your tanks. |
| Drag | Pans. |
| Pinch | Zooms. |

  A tap close beside a tank still hits it.
- **Reconnecting:** the player token is in localStorage. A reconnecting phone rejoins its side. A match with both players gone for 120 s ends.
- **Frame rate:** at least 30 fps with 16 tanks moving and fighting, on the iPhone 16 at the `medium` preset and on the OnePlus 7 at `low`. Every frame is drawn while a match runs.
- **Feedback:** a tap shows its feedback (a ring, the selection) at once, without waiting for the server.
- **Anti-goals:** no cartoon effects, no comic flashes, no bouncing debris. Tanks never drive through each other or pile up on one spot.
- **Language:** everything on disk is in English, including in-game text.
- **Commits:** by explicit path, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Branches:** English-named feature branches. A milestone goes to `main` (and so to the live deploy) only when done and reviewed.
- **Hosting:** the existing Coolify app `team-tanky`, with host port 3005 and container port 80 unchanged, and no new port or router. Any change on jarvis gets the jarvis wiki's documentation pass.

## Review Focus

1. **A queue at a choke point.** Eight tanks ordered across a bridge or up a ramp at once must all get across, or stop close behind, within a bounded time. They must never deadlock with zero speed forever. The test is in Task 1.
2. **Wrecks in a choke point.** A wreck that closes a bridge or a ramp must make the tanks behind it replan around it or stop with `unreachable`. They must never freeze while trying, and never enter blocked ground. The test is in Task 5.
3. **A phone that drops out.** A phone that locks or drops off Wi-Fi mid-match, or during the end screen, comes back with its token to the same side and gets the full state: tracks, craters and wrecks included. The test is in Task 8.
4. **Bad orders.** Orders for tanks that aren't yours, dead tanks, unknown ids or malformed JSON are ignored without a crash or effect. The test is in Task 8.
5. **Tiny tanks on screen.** At far zoom a tank is a few pixels across. A tap selects the nearest of your tanks within the hit radius in screen pixels, and the nearer one when two overlap. The test is in Task 2.

---

### Task 0: Merge phone performance (controller)

The controller does this task; no implementer subagent.

- [ ] Review `feat/phone-performance` (its own SDD review), merge it into `feat/eiland-wereld` and `main`, push, and confirm the deploy is live.
- [ ] Create the branch `feat/gameplay-demo` from that `main`. Every task below works on it, or on a worktree branch merged into it.

### Task 1: Multi-tank simulation core

**Files:**
- Create: `src/sim/rules.js`, `src/sim/drive.js`, `src/sim/match.js`, `tests/drive.test.js`, `tests/match.test.js`
- Delete: `src/sim/game.js`, `tests/game.test.js`. Their behaviours move into `drive.js` and their tests into `drive.test.js`.

**Interfaces:**
- Produces:
  - **`rules.js`:** `RULES` with:
    - `light` and `heavy`, each with `{hp, speedFactor, range, damage, reload, shellSpeed, bodyRadius}`. Use `shellSpeed` 100 m/s for both and `bodyRadius` 1.7 m light, 2.0 m heavy; these are the builder's starting values.
    - `heightBonusPerMetre` 0.01, `heightBonusMax` 0.3, `treeCover` 0.4, `captureTime` 15, `matchTime` 600, `duelStart` `{light: 3, heavy: 2}`, `abandonTime` 120.
  - **`drive.js`:**
    - `SIM_DT`;
    - `createTank({id, side, kind, x, z, heading}) -> Tank`, where `Tank` is `{id, side, kind, x, z, heading, turret, speed, mud, path, dest, stranded, hp, prevX, prevZ, prevHeading, prevTurret}`;
    - `planRoute(nav, tank, x, z) -> {ok: true, dest} | {ok: false, reason: 'blocked' | 'unreachable'}`: today's `orderMove` rules for one tank;
    - `stepDrive(nav, tank, speedFactor, others, tracks)`: one step with today's rules, plus avoidance of `others` (the other live tanks and wrecks as circles);
    - `createTrackLog() -> {count, data}`: 4 floats per stamp (x, z, heading, wet), with no maximum.
  - **`match.js`:**
    - `createMatch(level, nav, {mode: 'sandbox' | 'duel', seed}) -> Match`, where `Match` is `{level, nav, mode, time, tanks, wrecks: [], shells: [], craters: [], capture: {owner: null, progress: 0}, result: null, tracks, events: [], rng, nextId}`. In duel mode it places `RULES.duelStart` tanks per side in a loose block in front of each base, facing the centre (558, 298). Sandbox does the same, so there is something to drive.
    - `orderMove(match, side, ids, x, z) -> {ok: true, dests: {[id]: {x, z}}} | {ok: false, reason}`. It ignores ids that aren't the side's live tanks. A group gets distinct slots around the point, about 7 m apart, each snapped to drivable ground in the tanks' region.
    - `stepMatch(match)`: steps every tank, and later (Tasks 5 and 6) combat, capture and the result. Events are appended to `match.events`.
    - `drainEvents(match) -> event[]`: returns the events and empties the list.

- [ ] **Step 1: Port the tests.** Move every test in `tests/game.test.js` to `tests/drive.test.js` on the new API, with the same assertions: braking, turning on the spot, never entering blocked ground, the stranded exit, snapping, mud, track stamps and growth.
- [ ] **Step 2: Write the new tests in `tests/match.test.js`:**
  - `duel start places 3 light + 2 heavy per side on drivable ground near their base`;
  - `tanks never overlap`: 8 tanks ordered to the same point on the open fixture for 60 s. After every step, every pair is at least `bodyRadius_a + bodyRadius_b` apart, and all 8 stop within 20 m of the point;
  - `group slots are distinct`: the `orderMove` dests are pairwise at least 6 m apart;
  - `choke point does not deadlock` (Review Focus 1): 8 tanks on `richLevel()` are ordered across its bridge. Within 120 s, each has arrived or stands within 25 m of its dest, and none has had zero speed with a path for more than 10 s in a row;
  - `an idle friendly tank in the way does not stop a moving one`: the mover arrives;
  - `orders for the other side's or unknown ids are ignored`.
- [ ] **Step 3: Run** `npm test`. Expected: the new tests FAIL (the modules are missing).
- [ ] **Step 4: Implement.** Split `game.js` into `drive.js` (per-tank) and `match.js`. Choose the avoidance method; it is yours, as long as the tests pin the behaviour. Keep `prev*` per tank for drawing.
- [ ] **Step 5: Run** `npm test`. Expected: all PASS.
- [ ] **Step 6: Commit:** `feat: multi-tank simulation with avoidance and group orders`.

### Task 2: Tanks on screen, touch selection, `?sandbox`

**Files:**
- Create: `src/render/tank_view.js`, `src/input/selection.js`, `src/ui/hud.js`, `tests/selection.test.js`
- Modify: `src/main.js`, `style.css`, `README.md`

**Interfaces:**
- Consumes: `createMatch`, `orderMove`, `stepMatch` and `drainEvents` (Task 1); `stage.addMover` (`src/render/stage.js`); `sampleHeight` and `sampleNormal` (`src/world/level.js`); and `createGestures` `onTap`.
- Produces:
  - **`tank_view.js`:** `createTankView(stage, level, models) -> {update(units, alpha), setSelection(ids), showOrder({x, z, ok}), showRoutes(units), dispose()}`.
    - `units` is the array of `{id, side, kind, x, z, heading, turret, hp, mud, prevX, prevZ, prevHeading, prevTurret}`. Online play (Task 9) passes the same shape with `alpha` 1.
    - Until Task 4 lands, the placeholders are boxes for hull, turret, gun and tracks in faction colours: fleet blue-grey `#5d6f80`, mountain ochre `#b07a3a`.
    - Tanks follow and tilt with the ground. Mud darkens the lower hull. They cast into the movers' shadow map.
    - The selection shows as a ring on the ground. The route line and destination ring appear on the selected tanks. A refused order shows a short red ring.
  - **`selection.js`:** `createSelection({hitRadiusPx: 28, doubleTapMs: 350})` with `tap({units, side, screenOf, visibleIds, ground, now}) -> {select: ids} | {move: {ids, x, z}} | {attack: {ids, target}} | null`. `screenOf(unit) -> {x, y}`. It also has `all(units, side)` and `ids()`.
  - **`hud.js`:** `createHud({onAll, onSide?}) -> {element, setSide(side)}`, with the [All] button at the bottom left. The sandbox only adds a West/East side switch.
  - **URL:** `?sandbox` runs the match locally in the page (`createMatch(..., {mode: 'sandbox'})`, on a fixed-step clock with catch-up as in today's `createClock`). It draws every frame while a tank moves.

- [ ] **Step 1: Write the tests in `tests/selection.test.js`:**
  - `tap own tank selects only it`;
  - `tap another own tank switches`;
  - `tap selected tank again clears`;
  - `tap ground with a selection gives move`;
  - `tap ground with nothing selected gives null`;
  - `tap enemy with a selection gives attack`;
  - `double-tap selects all own tanks of that kind in visibleIds`;
  - `tap within 28 px of a tank hits it, beyond does not`;
  - `two overlapping own tanks: the nearer to the tap wins` (Review Focus 5);
  - `all() returns every live own tank`.
- [ ] **Step 2: Run** `npm test`. Expected: the selection tests FAIL.
- [ ] **Step 3: Implement** `selection.js`, then `tank_view.js`, `hud.js` and the `?sandbox` wiring in `main.js`. Document `?sandbox` in `main.js`'s header and the README.
- [ ] **Step 4: Run** `npm test`. Expected: all PASS.
- [ ] **Step 5: Check visually.** Take a screenshot (`tools/screenshot.mjs`, own port) of `?sandbox` at a near and a medium zoom with a selection and a route. In phone emulation (844×390, DPR 3, touch), order a group across the Old Bridge and see the tanks spread and queue.
- [ ] **Step 6: Commit:** `feat: tanks on screen with touch selection in ?sandbox`.

### Task 3: Permanent tracks

**Files:**
- Create: `src/render/wear_map.js`
- Modify: `src/render/terrain_view.js`, `src/main.js`

**Interfaces:**
- Consumes: `match.tracks` (Task 1).
- Produces: `createWearMap(level) -> {texture, stampNew(tracks), restampAll(tracks), stampCrater(x, z, r)}`, read by the terrain shader. The rest is the hand-built world plan's Task 17 text for the wear map and spray, verbatim:
  - a CPU-held RGBA map at 0.25 m, uploaded in dirty rectangles with `copyTextureToTexture` and `generateMipmaps = false`;
  - R is churned earth and rut depth, A is wetness;
  - stamps use the `tread_dry` / `tread_wet` decals as the rib pattern;
  - wet ruts are darker than mud, with glints in the sun;
  - stamps are wider when a tank turns on the spot;
  - `restampAll` runs after a context loss;
  - spray: at most 120 particles behind moving tanks, picture only.

  Added here:
  - G is scorch, for `stampCrater` (used by Task 7).
  - The cost per frame doesn't depend on the number of stamps.

- [ ] **Step 1: Implement.** Stamp only new stamps each frame (`tracks.count` since last time).
- [ ] **Step 2: Check.** In `?sandbox`, drive through mud and over grass for 10 minutes. The tracks persist and the frame time does not rise. Compare a screenshot with the crop `art/crops/tank_tracks*`.
- [ ] **Step 3: Run** `npm test`. Expected: PASS.
- [ ] **Step 4: Commit:** `feat: permanent tank tracks in a wear map`.

### Task 4: Faction tank models (art; can run in parallel with Tasks 2–3)

**Files:**
- Create: `tools/blender/kit/tanks.py`, `tests/tanks_kit.test.js`, and these models (near + `_far`) in `assets/models/`:
  - `tank_fleet_light.glb`, `tank_fleet_heavy.glb`;
  - `tank_mountain_light.glb`, `tank_mountain_heavy.glb`.
- Modify: `src/render/tank_view.js` (load the models; keep the placeholders as the fallback when a model is missing), `art/sources/README.md` (nothing downloaded; note that the models are scripted).

**Interfaces:**
- Produces: each GLB uses the kit conventions of `tools/blender/kit/props.py`: Y-up, metres, one material, vertex colours, no textures. The nodes:
  - `hull`;
  - `turret`, with its pivot on the turret ring;
  - `gun`, a child of `turret`;
  - an empty `muzzle` at the gun's tip.

  Front is +X in glTF (heading 0 = +X in the sim).

| Kind | Length | Near model | Far model |
|---|---|---|---|
| Light | 5.5–6.5 m | ≤ 3000 triangles | ≤ 600 triangles |
| Heavy | 7–8 m | ≤ 3000 triangles | ≤ 600 triangles |

  The far model keeps the near model's box.
- Style (`art/LOOK_AND_FEEL.md`):
  - **Fleet** (`art/boards/r4-B-tanks-vloot.jpeg`): low and round, round turret, blue-grey riveted steel, brass, a mast with a pennant.
  - **Mountain** (`art/boards/r6-A-tanks-berg-eigen-vormen.jpeg`): tall and angular, big sloped plates, ochre and rust, canvas, a hanging lantern, no rivets.
  - The heavy tank has the long gun. Faction and kind must read from overview height at phone size.

- [ ] **Step 1: Write the tests in `tests/tanks_kit.test.js`:** the nodes are present, the triangle budgets hold, the lengths are in range, and the far box matches the near box within 5%.
- [ ] **Step 2: Build** with Blender headless, as the header of `structures.py` describes.
- [ ] **Step 3: Check visually.** Render check images in `shots/tanks/`, next to the boards. In `?sandbox`, take screenshots at near, medium and overview zoom in phone emulation: can you tell the faction and the kind?
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit:** `feat: fleet and mountain tank models in the boards' style`.

### ★ Milestone 1 review (owner)

The controller merges `feat/gameplay-demo` to `main` (deploy). The owner drives tanks in `?sandbox` on his phone and gives feedback. The controller records the feedback in the ledger before Task 5.

### Task 5: Combat in the simulation

**Files:**
- Create: `src/sim/combat.js`, `tests/combat.test.js`
- Modify: `src/sim/match.js`, `src/sim/drive.js` (turret turning)

**Interfaces:**
- Consumes: `Match` and `RULES` (Task 1), `blockCircle` and `relabelRegions` (`src/world/navgrid.js`), and `level.props` with `propBlocks` (`src/world/level.js`) for tree cover.
- Produces:
  - `orderAttack(match, side, ids, targetId) -> {ok: true} | {ok: false, reason: 'invalid'}`. A tank with an ordered target drives into range of it, then fires.
  - **Without an order:** a tank fires at the nearest enemy in range.
  - **Turret:** it turns at a rate you choose, and the tank fires only when aimed within a small angle.
  - **Shells** are `{id, from: {x, y, z}, to: {x, y, z}, t0, flight, hit}`. The outcome is decided at launch with `match.rng`: hit chance = `clamp(0.95 − 0.5 · d / range, 0.1, 0.95)` × (1 − `treeCover` if the target is among trees). The effective range includes the height bonus.
  - **Among trees:** at least 3 blocking tree props within 8 m of the target (builder's definition).
  - **Hits and misses:** a hit lands on the target. A miss lands at a point scattered near it and adds a crater `{x, z, r: 2.5}`.
  - **Destroyed tanks:** at `hp` ≤ 0 a tank becomes a wreck `{id, side, kind, x, z, heading}`, and `blockCircle(nav, x, z, bodyRadius)` plus `relabelRegions` run. Tanks that are stranded or that lose their route use the existing replanning and stranded rules.
  - **Events:** `shot`, `hit`, `miss`, `crater`, `destroyed`.

- [ ] **Step 1: Write the tests in `tests/combat.test.js`:**
  - `in range and aimed, a tank fires every reload seconds`;
  - `out of range, no shot`;
  - `height bonus extends range by 1% per metre up to 30%`;
  - `tree cover lowers the hit rate by 40%`: over 2000 seeded shots, the rate is within ±3% of expected;
  - `damage per hit as RULES`;
  - `destroyed tank becomes a wreck that blocks the nav`;
  - `an ordered target is chased into range`;
  - `same seed, same orders gives the same match`;
  - `a wreck closing a bridge`: the tanks behind it replan or stop with `unreachable`. They never stand still with a path for more than 10 s, and they never enter blocked cells (Review Focus 2).
- [ ] **Step 2: Run** `npm test`. Expected: the combat tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: all PASS.
- [ ] **Step 5: Commit:** `feat: tank combat with shells, wrecks and craters in the simulation`.

### Task 6: Capture, match clock and the duel result

**Files:**
- Create: `src/sim/capture.js`, `tests/capture.test.js`
- Modify: `src/sim/match.js`

**Interfaces:**
- Consumes: `level.sites` (the `capture` site), `Match` (Task 1) and wrecks (Task 5).
- Produces:
  - `match.capture` is `{owner: 0 | 1 | null, progress: -1..1}`. +1 is fully side 0, −1 fully side 1.
    - While only one side's live tanks stand in the ring, progress moves towards that side by `1 / captureTime` per second.
    - It crosses 0 before it can fill for the other side. Owner changes at ±1, and becomes null when progress passes 0.
  - `match.result` is `null` or `{winner: 0 | 1 | null, reason: 'eliminated' | 'plateau' | 'health' | 'draw'}`, using the duel win rules from the Global Constraints, evaluated every step. When `result` is set, `stepMatch` does nothing more.
  - Events: `captured`, `ended`.

- [ ] **Step 1: Write the tests in `tests/capture.test.js`:**
  - `alone in the ring fills in 15 s`;
  - `both sides in the ring: progress stands still`;
  - `retaking needs emptying first`;
  - `wrecks do not count`;
  - `eliminating all enemy tanks ends with eliminated`;
  - `at 600 s the plateau owner wins`;
  - `no owner at 600 s: more total health wins`;
  - `equal health: draw`;
  - `after the result, steps change nothing`.
- [ ] **Step 2: Run** `npm test`. Expected: the capture tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: all PASS.
- [ ] **Step 5: Commit:** `feat: plateau capture and the duel result`.

### Task 7: Combat on screen and the match HUD

**Files:**
- Create: `src/render/combat_view.js`, `src/ui/match_hud.js`
- Modify: `src/render/tank_view.js` (wrecks, health bars), `src/main.js`, `style.css`

**Interfaces:**
- Consumes: shells, wrecks, events and capture (Tasks 5–6), and `wearMap.stampCrater` (Task 3).
- Produces:
  - `createCombatView(stage, level) -> {update(shells, now), onEvents(events)}`:
    - shells as small tracers;
    - a muzzle flash and a smoke puff on `shot`;
    - an explosion (short fireball, smoke, thrown dirt) on `hit`, `miss` and `destroyed`;
    - craters via `stampCrater`;
    - a capture ring on the ground in the owner's colour, showing progress.

    These are all within the anti-goals, and they are cheap: pooled meshes or points, nothing allocated per frame.
  - **Wrecks:** the tank model in burnt colours, kept for the whole match, with a slow smoke plume for a while after death.
  - **Health bars:** above damaged and selected tanks only.
  - `createMatchHud() -> {element, update({time, capture, side, result})}`:
    - top bar: timer `⏱ m:ss` (counting down from 10:00) and the plateau bar with its owner;
    - the end screen ("You win" / "You lose" / "Draw", the reason, and a [Rematch] button that calls `onRematch`).
  - `?sandbox` runs `mode: 'duel'`, so all of this can be tried on one device.

- [ ] **Step 1: Implement.**
- [ ] **Step 2: Check.** Play a sandbox duel through to the end, with screenshots of a firefight, the craters, a wreck, the capture ring and the end screen. Measure frame time with all 10 tanks fighting in phone emulation, and record it in the report.
- [ ] **Step 3: Run** `npm test`. Expected: PASS.
- [ ] **Step 4: Commit:** `feat: combat effects, wrecks, capture ring and match HUD`.

### Task 8: The game server

**Files:**
- Create:
  - `server/main.js`, `server/static.js`, `server/lobby.js`, `server/level_fs.js`;
  - `src/net/protocol.js`;
  - `tests/server_static.test.js`, `tests/server_match.test.js`, `tests/protocol.test.js`.
- Modify:
  - `package.json` (`"dependencies": {"ws": "<exact version>"}`, script `start`) and `package-lock.json`;
  - `Dockerfile` (`node:26-alpine` pinned by digest, `npm ci --omit=dev`, `CMD ["node", "server/main.js"]`, listening on port 80);
  - `.forgejo/workflows/ci.yml` (`npm ci` before `npm test`);
  - `README.md` (Deploy and Run sections).
- Delete: `deploy/nginx.conf`. Move its rules into `static.js` with a comment.

**Interfaces:**
- Consumes: `createMatch`, `orderMove`, `orderAttack`, `stepMatch` and `drainEvents` (Tasks 1, 5, 6); `decodePng` and `buildLevel`; `buildNavGrid` and `applyObstacles`.
- Produces:
  - **`level_fs.js`:** `loadLevelFromDisk(root, name) -> Level`, as `tests/helpers/level_folder.js` does, with `zlib.inflateSync`.
  - **`static.js`:** `serveStatic(req, res, root)`.
    - Only the paths the browser loads: `index.html`, `style.css`, `src/`, `vendor/`, `assets/`, `levels/`, `version.txt`. Never `server/`, `tests/` or dotfiles. Path traversal is refused.
    - MIME types: `.js` `text/javascript`, `.glb` `model/gltf-binary`, `.u16` `application/octet-stream`, `.json`, `.png`, `.jpg`, `.css`, `.html`.
    - gzip when the client accepts it, for js, css, json, svg, `.u16` and `.glb`, cached in memory after the first compression.
    - `Cache-Control: no-cache` plus a strong ETag, and 304 on `If-None-Match`.
  - **`protocol.js`:**
    - Client → server: `{type: 'hello', token?}`, `{type: 'play'}`, `{type: 'move', ids, x, z}`, `{type: 'attack', ids, target}`, `{type: 'rematch'}`.
    - Server → client: `{type: 'welcome', token, side: 0 | 1 | null, state: 'idle' | 'waiting' | 'playing' | 'ended' | 'full'}`, `{type: 'full', ...state}`, `{type: 'snap', t, tanks, shells, capture, time, events, stamps}`, `{type: 'refused', reason, x, z}`.
    - `parseClientMessage(text) -> message | null`: null for anything malformed. `encodeFull(match)` and `encodeSnap(match, events, stampsFrom)`. The tank tuples carry `id, side, kind, x, z, heading, turret, hp, mud`.
  - **`lobby.js`:** `createLobby({createMatch, now})`. It handles players with tokens, the first Play getting side 0 and the second side 1, the match starting when both are in, reconnection by token to the same side with a `full` state, a third visitor getting `state: 'full'`, the match ending when both have been gone for 120 s, and rematch when both tap it. Pure: the WebSocket glue lives in `main.js`.
  - **`main.js`:** an HTTP server plus `ws` on the same port, `PORT` (default 80). The match steps at `SIM_DT` and snaps every 2nd step. Each new track stamp goes out once.

- [ ] **Step 1: Write the tests.**
  - **`tests/server_static.test.js`:**
    - `MIME types for .js, .json, .glb, .u16`;
    - `gzip when accepted`;
    - `304 on matching ETag`;
    - `no-cache header`;
    - `traversal and server/ paths give 404`.
  - **`tests/protocol.test.js`:**
    - `malformed or unknown messages parse to null`;
    - `snap round-trips tank tuples`.
  - **`tests/server_match.test.js`:** a real server on a free port, with two `ws` clients.
    - `two players get sides 0 and 1 and snaps start`;
    - `a move order changes the tank's dest in later snaps`;
    - `orders for the other side's or dead or unknown tanks change nothing` (Review Focus 4);
    - `a dropped client reconnects with its token to the same side and receives full state including stamps, craters and wrecks` (Review Focus 3, also during `ended`);
    - `third visitor gets full`;
    - `both gone 120 s ends the match` (with an injected clock);
    - `rematch when both ask`.
- [ ] **Step 2: Run** `npm test`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** Look up the node image digest with `docker buildx imagetools inspect node:26-alpine` (or the registry API).
- [ ] **Step 4: Run** `npm ci && npm test`. Expected: all PASS. Then build the image locally if Docker is available, run it, and fetch `/`, a `.js` file, `level.json` and `height.u16`.
- [ ] **Step 5: Commit:** `feat: Node game server serving the site and running matches`.
- [ ] **Step 6 (controller, on jarvis):** after the deploy, check Coolify's app settings: port 80, a health check on `/` if one is configured. Run the jarvis wiki documentation pass:
  - the Services section (now a Node server with a WebSocket, not nginx);
  - Network & DNS (WebSocket through Traefik);
  - the diagrams, if the container's description changed.

### Task 9: Online play in the page

**Files:**
- Create: `src/net/client.js`, `src/net/interp.js`, `src/ui/play_overlay.js`, `tests/interp.test.js`
- Modify: `src/main.js`, `style.css`, `README.md`

**Interfaces:**
- Consumes: `protocol.js` (Task 8); the tank, combat and wear views and the HUDs (Tasks 2, 3, 7); and `selection.js` (Task 2).
- Produces:
  - **`interp.js`:** `createSnapshotBuffer({delay: 0.1})` with `push(snap, arrivalSeconds)` and `sample(nowSeconds) -> units` (positions interpolated, headings and turrets along the shortest angle).
    - It holds the last snapshot when none is newer, and never extrapolates beyond 0.25 s.
    - After a gap (a background tab) it jumps to the newest snapshot instead of replaying.
  - **`client.js`:** `connectGame({url, onWelcome, onFull, onSnap, onRefused, onState}) -> {send(msg), close()}`.
    - It reconnects with backoff (0.5 s doubling to 5 s) and sends `hello` with the token from `localStorage['tanky.token']`, read and written in try/catch.
    - It asks for a screen wake lock while `playing`, and asks again on `visibilitychange`.
  - **`play_overlay.js`:** the island behind a [Play] button, then "Waiting for the other player…", "Match in progress" for a third visitor, and the end screen from Task 7's HUD with [Rematch].
  - **Default page:** online play. `?sandbox` stays local. `?debug`, `?view`, `?q` and `?grid` keep working.
  - **Orders:** sent at once, with the local ring shown before any answer. A `refused` answer turns the ring red.
  - **Camera:** starts at the player's own base.

- [ ] **Step 1: Write the tests in `tests/interp.test.js`:**
  - `interpolates between two snaps at now − 100 ms`;
  - `shortest-angle heading interpolation across ±π`;
  - `holds the last snap, extrapolates at most 0.25 s`;
  - `after a gap jumps to the newest snap`.
- [ ] **Step 2: Run** `npm test`. Expected: the interp tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: all PASS.
- [ ] **Step 5: Check end to end, locally.**
  - Run `node server/main.js` with `PORT` set, and open two headless browsers in phone emulation.
  - Both tap Play. Order moves and an attack from both sides. Kill one client's connection and reopen it: same side, full state.
  - Play to the end screen and the rematch.
  - Take screenshots of both screens.
- [ ] **Step 6: Commit:** `feat: online two-player duel in the page`.

### ★ Milestone 2 review (owner)

The controller merges to `main` (deploy) and runs a quick live check with two headless clients against https://team-tanky.home.mycreativity.nl. The owner plays a duel against his son on their phones, and the controller asks for fps numbers from both phones. That feedback goes into the milestone 3 plan.
