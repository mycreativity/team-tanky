# Salvage economy, step 1: rings out, base kill, salvage of wrecks — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the capture rings with a base-kill game (HQ with HP, 15-minute damage tiebreak) and add the salvage tank that tows wrecks home for money, with an options bar, soot marks and bot support, on all of: sandbox, online and admin page.

**Architecture:** Sim stays pure: a new `src/sim/hq.js` (HQ records as attackable targets with negative ids), `src/sim/result.js` (the duel result), `src/sim/salvage.js` (tow, deliver, auto). Everything new goes through `match.js` orders (`orderSalvage`, `orderAuto`, `orderBuy` kind `salvage`) so the page, the server and the bot share one path. The page gets one shared options bar (`src/ui/options_bar.js`), a Blender salvage model on the existing tank contract, and a separate low-resolution soot layer in the wear map.

**Tech Stack:** Plain ES modules, no build step; three.js r160 from `vendor/`; Node 24 `node:test`; `ws` on the server; Blender 4 headless for the model.

**Spec:** `docs/superpowers/specs/2026-12-06-salvage-economy-design.md` (section "Step 1" plus "Decided by the owner", "Controller's calls", "Controller's calls after the builder check"). Read it before starting. Steps 2 and 3 (crates, factory, rocket tank) are out of scope.

## Global Constraints

- No build step. three.js r160 from `vendor/`. The server's only dependency is `ws`.
- The sim is pure and deterministic: no DOM, no Three.js, all randomness from the seeded `match.rng` (the bot from its own `mulberry32`). The server is authoritative.
- Levels are not rebuilt and exported level files are not changed (`level.json`, `height.u16`, PNGs, `props.json`, `decals.json`, `build.py`). `capture` entries in `level.json` `sites` stay and are ignored. `levels/*/capture_points.json` and `levels/*/sizes.json` are not Blender exports: the first goes, the second is regenerated with `node tools/write_sizes.mjs`.
- Phone first: 844 x 390, every new button at least the shared tap size (`--tap`, 44px in `style.css`), inside the safe area.
- Keep everything in this repo.
- Tests run with `npm test` (Node 24); the summary prints `ℹ pass` and `ℹ fail`. Every task ends with `ℹ fail 0`.
- Blender: `/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/blender/kit/<x>.py`.
- The computer opponent stays unannounced: no UI text, hint, How to play card, README line for players, or end-screen string may name it.
- Every new tunable value lives in `RULES` (`src/sim/rules.js`) so the admin page (`src/admin/admin_page.js`) shows it (add the new key to its `GROUPS` / `BY_KEY` so it is not under "Other"). `tests/balance.test.js` and `tools/balance.mjs` keep running.
- Repo convention: file-header comments describe the file's rules; update them in the same task when the code they describe changes. Existing comments you do not change stay.
- zsh: never pass an unquoted glob to a command; quote `"src/**"`-style patterns or list files.
- Commit per task on the current branch (`feat/polish`); end every commit message with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Another worktree (`.worktrees/t23`) is active: never touch it.

## Review Focus

Failure modes the spec implies; each has its test in the named task.

1. Both HQs reach 0 hp in the same step, or the clock runs out in the step an HQ dies: the HQ kill wins over the clock; both dead is a draw; equal damage at 900 s is a draw. (Task 2)
2. A salvage tank is killed while towing, or its wreck is picked up by the enemy salvage tank first, or the match ends mid-tow: the load drops behind it (grid blocked again, no money), a vanished target clears the claim, nothing is paid twice, orders refuse with `ended`. (Task 3)
3. Reconnect or late join mid-match: the full state restores a towed wreck, the auto flags, both HQ hit points, every soot mark and a destroyed HQ's ruin, with no duplicate soot on a repeated full state. (Tasks 3, 6)
4. Mixed selection (salvage tanks plus combat tanks, or only salvage tanks): an attack tap never orders a gunless tank (and never crashes with only gunless ones selected), Automatic changes only the salvage tanks and shows on only when all of them are on, a wreck tap only orders salvage tanks. (Task 5)
5. Nothing to fetch or nowhere to go: the nearest wreck is unreachable (auto must not search every step), no wreck is safe (wait at base), an HQ target is behind a cliff (the tank drives until it sees it), a test level without `baseSites` (HQ falls back to a box at the base point). (Tasks 2, 3)

---

## File map

Create: `src/sim/hq.js`, `src/sim/result.js`, `src/sim/salvage.js`, `src/ui/options_bar.js`, `assets/models/tank_salvage.glb`, `assets/models/tank_salvage_far.glb`, `assets/ui/tank_salvage.png`, tests `tests/result.test.js`, `tests/hq.test.js`, `tests/salvage.test.js`, `tests/options_bar.test.js`, `tests/tow_pose.test.js`, `tests/copy.test.js`.
Delete: `src/sim/capture.js`, `src/sim/score.js`, `tools/capture_points.mjs`, `levels/*/capture_points.json` (three files), `tests/capture.test.js`, `tests/points.test.js`, `tests/capture_points.test.js`.
Modify (main ones): `src/sim/{rules,match,combat,drive,money,stats,sight,bot}.js`, `src/world/{level,navgrid}.js`, `src/level/load_level.js`, `server/{level_fs,lobby}.js`, `src/net/{protocol,online_view,online_game,interp}.js`, `src/input/selection.js`, `src/ui/{buy_panel,match_hud,moments,hints,how_to_play,awareness,edge_markers,health_bars,play_overlay,hud}.js`, `src/audio/cues.js`, `src/render/{combat_view,combat_fx,tank_view,base_view,wear_stamp,wear_map,terrain_view}.js`, `src/admin/admin_page.js`, `src/main.js`, `index.html`, `style.css`, `tools/{balance,base_sites,screenshot,write_sizes}.mjs`, `tools/blender/kit/tanks.py`, `README.md`, and the tests that mention removed things.

---

### Task 1: Rings out (capture, score and point income removed everywhere)

Pure removal; the match keeps its old elimination / clock rules until Task 2 replaces them. One task because the sim API, protocol, level loader and UI modules import each other: none can go alone and keep `npm test` green.

**Files:**
- Delete: `src/sim/capture.js`, `src/sim/score.js`, `tools/capture_points.mjs`, `levels/island_01/capture_points.json`, `levels/island_02/capture_points.json`, `levels/island_03/capture_points.json`, `tests/capture.test.js`, `tests/points.test.js`, `tests/capture_points.test.js`
- Create: `src/sim/result.js`, `tests/result.test.js`
- Modify: `src/sim/rules.js`, `match.js`, `money.js`, `stats.js`, `bot.js`, `combat.js` (header only), `src/world/level.js` (drop `CAPTURE_POINTS`, `capturePoints()`, `Level.points`, the parse of the file; keep `SITE_KINDS` with `'capture'`), `src/level/load_level.js`, `server/level_fs.js`, `src/net/protocol.js`, `online_view.js`, `online_game.js`, `src/ui/{match_hud,moments,hints,how_to_play,awareness,buy_panel,play_overlay,edge_markers}.js`, `src/audio/cues.js`, `src/render/{combat_view,combat_fx}.js`, `src/admin/admin_page.js`, `src/main.js`, `index.html` (modulepreload of the two deleted files), `style.css` (`.points-*`, `.score-*` rules), `tools/{balance,base_sites,screenshot}.mjs`, `tools/write_sizes.mjs`, `levels/*/sizes.json` (regenerated), `tests/helpers/level_fixture.js` (drop `smallPoints`), and every test the grep below lists.

**Interfaces:**
- Produces `src/sim/result.js`: `duelResult(match): {winner: 0|1|null, reason: 'eliminated'|'health'|'draw'} | null` and `stepResult(match): void` (sets `match.result`, pushes `{type:'ended', winner, reason}` once). Rules for now: old elimination (no tank and cannot afford a light), then at `RULES.matchTime` more total tank hp wins (`'health'`), else draw.
- `src/sim/money.js`: `incomeRate(): number` (no arguments, returns `RULES.income`), `canAfford`, `SLACK`, `stepMoney(match)` unchanged otherwise. `pointsOwned` is gone.
- `match.points`, `match.capture`, `match.score`, `match.scoring` are gone. Protocol `full`/`snap` lose `points`, `capture`, `score`; `stats` entries lose `points`. `Level.points` is gone.
- `RULES` loses `captureTime`, `captureTimeSmall`, `scoreTarget`, `incomePerPoint`, `incomeBonus2`. `income: 2` stays.

- [ ] **Step 1: Write the failing tests.** In `tests/result.test.js` (ported from the surviving parts of `tests/capture.test.js`; use `fixtureLevel()` with no `sites`/`smallPoints`):
  - `'RULES has no capture or score keys'`: `for (const k of ['captureTime','captureTimeSmall','scoreTarget','incomePerPoint','incomeBonus2']) assert.equal(k in RULES, false)`; `RULES.income === 2`.
  - `'a match has no points, capture, score or scoring'`: `createMatch(...)` has none of the four keys.
  - `'income is RULES.income for both sides, always'`: step 30 times, `m.rate` deep-equals `[2, 2]`, `incomeRate() === 2`.
  - `'a side with no tank and too little money is eliminated'` (reason `'eliminated'`), `'both out at once is a draw'`, `'at matchTime more tank hp wins (health), equal hp is a draw'`, `'once result is set a step changes nothing and orders refuse with ended'`.
  Also update `tests/protocol.test.js`: `full` and `snap` objects have no `points`/`capture`/`score` keys; `stats` entries have exactly `destroyed, lost, shots, hits, bought`. Update `tests/hints.test.js`, `moments.test.js`, `match_hud.test.js`, `awareness.test.js`, `buy_panel.test.js`, `cues.test.js`, `play_overlay.test.js`, `combat_fx.test.js` to the new signatures decided in Step 3.

- [ ] **Step 2: Run to see failures.** `npm test 2>&1 | grep -E "^ℹ (pass|fail)"`. Expected: fail > 0 (missing `result.js`, old keys present).

- [ ] **Step 3: Remove the rings, file by file.** Find every reference with `grep -rnE "capture|scoringSide|HOLD_TO_SCORE|scoreReached|scoreTarget|incomePerPoint|pointsOwned|plateau|\.points\b|setCapture|setPoints|captureArcInto|pointCaps" src server tests tools index.html style.css` (ignore DOM `setPointerCapture`, `{capture: true}` listener options and `spray.points`). Decisions the grep cannot make:
  - `result.js` as in Interfaces. `match.js`: `stepMatch` in a duel runs `stepMoney` then `stepResult`; `createMatch` drops the capture setup; update the header paragraphs about capture and score.
  - `bot.js`: `setup()` no longer calls `capturePoints`; `geo.site` is always `midpoint(own base, enemy base)` with `r = 12.5` (the old single-point path), `geo.multi` is always false, delete the three-point code (`BIG_TIE`, `SMALL_TIE`, `geo.points`, `geo.targets`, `groupSize`, point-based `fresh(.., point)` and the "move on to the enemy's point" logic). Tanks now contest the middle. Task 8 replaces this behaviour; this task only keeps the bot running. `tests/bot.test.js` and `tests/lobby_bot.test.js`: delete tests about points, keep the rest green.
  - `stats.js`: drop `points` and the bar loop in `tallyStep`.
  - `match_hud.js`: remove point marks, score meters and the `'points'`/`'plateau'` reasons; `reasonText` keeps `'eliminated'`, `'health'`, `'draw'`; the end card rows (`endStats` in `moments.js`) lose Score and Time on points. Leave the layout slots where the meters were free (Task 7 uses them).
  - `moments.js`: remove `two`/`twoEnemy` lines and `scoringSide`; `update(t, side, result)` (no `capture` parameter). `hints.js`: remove the `plateau` hint, `captureMoved`, `PLATEAU_AFTER_S`; `frame(now, selectedCount, enemyVisible, time)`. `awareness.js`: remove the `plateau` kind, `capture`/`points` parameters and `MAX_POINTS`; `KINDS = ['hit','lost','selected']`. `cues.js`: drop the `captured` handling and the `plateau_*` cue entries. `buy_panel.js`: remove `bonusOn`, the bonus pulse and the `capture` parameter. `combat_view.js`/`combat_fx.js`: remove the rings and `captureArcInto`/`pointCaps`.
  - `how_to_play.js`: replace the card "The points" and the goal line with temporary text "Destroy every enemy tank." (Task 7 writes the final copy).
  - Levels: `git rm` the three `capture_points.json`, then `node tools/write_sizes.mjs` and commit the regenerated `sizes.json`; `tools/write_sizes.mjs`, `server/level_fs.js`, `load_level.js` stop listing the file; `tools/base_sites.mjs` keeps its checks except the routes to capture points (keep the route between the two start points). `tests/level.test.js`, `level_files.test.js`, `load_sizes.test.js`, `load_progress.test.js`, `base_sites.test.js` adapted.
  - `tools/balance.mjs` and `tools/screenshot.mjs`: remove the point/score columns and `setPoints` debug calls (`main.js` loses `setPoints`).
  - `admin_page.js`: drop the removed keys from `BY_KEY`.
  - `index.html`: remove the two `modulepreload` lines; add `./src/sim/result.js`.

- [ ] **Step 4: Run the full suite.** `npm test 2>&1 | grep -E "^ℹ (pass|fail)"`. Expected: `ℹ fail 0`. Also `node tools/balance.mjs 2` prints its table without error, and `grep -rniE "capture_points|incomePerPoint|scoreTarget" src server tools tests` finds nothing (docs under `docs/` are history and stay).

- [ ] **Step 5: Commit.**
```bash
git add -A src server tests tools levels index.html style.css
git commit -m "refactor: remove capture points, score meters and point income"
```
(`git add -A` on those directories only; do not add `.worktrees` or `.playwright-mcp`.)

---

### Task 2: HQ with HP, attackable, base-kill win

**Files:**
- Create: `src/sim/hq.js`, `tests/hq.test.js`
- Modify: `src/sim/rules.js`, `match.js`, `combat.js`, `sight.js`, `result.js`, `stats.js`, `src/net/protocol.js`, `src/admin/admin_page.js`, `src/ui/{match_hud,play_overlay}.js` (reason strings), `src/audio/cues.js` and `src/ui/awareness.js` (ignore `destroyed` of kind `'hq'` for the tank-lost cue and marker), `tests/{result,match,combat,protocol,server_match,money}.test.js`, `tools/balance.mjs` (reasons column keeps working)

**Interfaces:**
- `RULES.hq = { hp: 1500 }`; `RULES.matchTime = 900`; `RULES.duelStart = { light: 2, heavy: 0 }`. `createMatch` already builds its start block from `RULES.duelStart` (keep `heavy: 0` as a key so the admin page lists it). `RULES.income` stays 2.
- `src/sim/hq.js`:
  - `hqId(side: 0|1): number` = `-1 - side`; `isHqId(id): boolean` = `id < 0`.
  - `createHqs(level): [Hq, Hq]`, `Hq = {id, side, kind: 'hq', x, z, heading, length, width, hp}` from `level.baseSites` (`side` match); a level without them gets a box `BASE_HQ.length x BASE_HQ.width` at `baseOf(level, side)` heading toward `islandCentre(level)`.
  - `hqGap(hq, x, z): number` = `baseDistance(hq, x, z)` (metres from a point to the footprint).
  - `damageHq(match, hq, dmg, by): void` lowers `hp`; at `hp <= 0` sets `hp = 0` and pushes `{type:'destroyed', id: hq.id, side, kind:'hq', x, z, heading, by}`.
  - `targetOf(match, id)`: a live tank, or the live HQ for a negative id, else `null`.
- `match.hqs: [Hq, Hq]`. `orderAttack(match, side, ids, targetId)` accepts a negative id of the enemy's HQ with `hp > 0` (own HQ or dead HQ: `{ok:false, reason:'invalid'}`). Tank `target` may hold an HQ id; `routes[id].target` carries it.
- Shells at an HQ always hit (no `match.rng` draw): `fireShell` aims at the footprint point nearest the shooter pushed 0.3 m outward at `HIT_HEIGHT`; `land()` calls `damageHq`; the `'hit'` event is `{type:'hit', id: hq.id, ..., damage, hp}`.
- `sight.js`: `canSeeBase(level, shooter, hq, wrecks): boolean` uses the same aim point, so the HQ's own box does not block its own line; terrain, rocks and wrecks still do.
- Auto-aim never picks an HQ: the HQ is shot only on an explicit attack order.
- `result.js` rules in order: an HQ at 0 hp loses (`reason 'base'`, both at once: draw `'draw'`); at `matchTime` (keep the existing `TIME_SLACK`) the lower HQ hp loses (`reason 'damage'`), exact tie `'draw'`. The old elimination rule and the `'health'` reason are removed.
- Protocol: `full` and `snap` gain `hq: [hp0, hp1]` (rounded to 1/100); `decodeFull`/`decodeSnap` pass it through.
- `stats.js`: `'destroyed'` events with `kind === 'hq'` are not counted as tanks lost/destroyed.

- [ ] **Step 1: Write the failing tests** in `tests/hq.test.js` (use `fixtureLevel()` with and without `baseSites`, `createMatch(level, buildNavGrid(level), {mode:'duel', seed:1})`):
  - `'createHqs: one HQ per side with RULES.hq.hp, ids -1 and -2, on a level without baseSites a box at the base'`.
  - `'orderAttack on the enemy HQ is ok, on the own HQ or a dead HQ is invalid'`.
  - `'a light tank in range and sight of the HQ shoots it: hp falls by RULES.light.damage per shell and every shell hits'` (place a tank 20 m from the footprint, step 600 steps, `hq.hp === RULES.hq.hp - n * 15`, `m.shells` all `hit`).
  - `'range counts to the footprint, not the centre'` (tank at footprint distance `range - 1` but centre distance `range + 6` fires).
  - `'a tank without line of sight to the HQ (a cliff between) chases until it sees it and then fires'` (fixture `cliffs`).
  - `'auto-aim never fires at an HQ'` (tank without an order beside the enemy HQ fires nothing).
  - `'the HQ at 0 hp adds destroyed(kind hq) and ends the match with winner = the other side, reason base'`.
  - `'two HQs at 0 hp in one step: draw; an HQ dying in the step the clock runs out: base wins'` (set `hp` directly, call `stepMatch`).
  - `'at matchTime the HQ with less hp loses (damage); equal hp is a draw'`; `'RULES.matchTime is 900 and duelStart is 2 light'`.
  - `'a match that a tank cannot afford to continue is not eliminated: no tanks, no money, play goes on'`.
  - `'stats ignore the HQ destroyed event'`.
  - Protocol: `'encodeFull and encodeSnap carry hq hit points'`.

- [ ] **Step 2: Run** `node --test tests/hq.test.js`. Expected: FAIL (module `hq.js` missing).

- [ ] **Step 3: Implement.** `hq.js` as in Interfaces. `combat.js`: replace `liveTank(match, id)` uses for chosen targets with `targetOf`; every place that measures the distance to a chosen target (`orderAttack` in-range test, `follow`, `chase` and its `usable()` end test, `attackInRange`, the aiming loop for the ordered target, `matchBusy`) uses one local helper `gap(target, from)` = `hqGap` for an HQ and `Math.hypot` otherwise; `effectiveRange` is unchanged (height bonus from the HQ's ground height). Line of sight uses `canSeeBase` for an HQ target (`sees()` caches by `t.id * 65536 + o.id`; use a separate key space for negative ids). `attackAngles` fans around the HQ centre with a ring radius of `ATTACK_RING * range + length/2`. `result.js` per Interfaces. Update the `createMatch`/`stepMatch` header text. `admin_page.js`: add `hq: 'Base'` to `GROUPS`. `match_hud.reasonText` / `play_overlay.REASONS`: `base` ("Your base is destroyed." / "The enemy base is destroyed."), `damage` ("Time ran out; your base had taken less damage." / "...more damage."), `draw`; delete `eliminated`/`health` strings. Do not mention any HQ rendering yet (Task 7).

- [ ] **Step 4: Run** `node --test tests/hq.test.js` then `npm test 2>&1 | grep -E "^ℹ (pass|fail)"`. Expected: `ℹ fail 0` (adapt old tests that assumed 1 light + 1 heavy at start or the old reasons).

- [ ] **Step 5: Commit** `git add -A src tests tools && git commit -m "feat: HQ with hit points, attack orders on it, base-kill result"`.

---

### Task 3: Salvage tank in the sim (tow, deliver, auto) and its network messages

**Files:**
- Create: `src/sim/salvage.js`, `tests/salvage.test.js`
- Modify: `src/sim/{rules,drive,match,combat,money,stats}.js`, `src/world/navgrid.js`, `src/net/protocol.js`, `src/net/interp.js`, `server/lobby.js`, `src/admin/admin_page.js`, `tests/{protocol,server_match,interp,combat,match}.test.js`

**Interfaces:**
- `RULES.cost.salvage = 150`. `RULES.salvage` (one object: the kind's stats and the economy values; the admin page lists it under "Salvage tank"): `{hp: 110, speedFactor: 1.0, range: 0, damage: 0, reload: 0, shellSpeed: 0, bodyRadius: 3.1, turretRate: 1.2, crater: 0, uphillK: 1.8, towSpeedFactor: 0.6, deliverRadius: 12, ownShare: 0.30, enemyShare: 0.50, dangerRange: 60, pickupSlack: 2}` (no muzzle fields: it cannot fire). `RULES.soot` is Task 6's.
- Tank fields (`createTank`): `tow: null | {id, side, kind, x, z, heading, turret}` (the wreck record, `x`/`z` kept at `towPoint`), `auto: false`, `fetch: null | wreckId`, `autoAt: 0` (match time of the next auto decision).
- `src/sim/combat.js`: `hasGun(kind): boolean` = `RULES[kind].range > 0`. `orderAttack` ignores tanks without a gun (all ignored: `{ok:false, reason:'invalid'}`); `steerAttacks`, the aiming loop, `matchBusy` skip gunless tanks; `effectiveRange` returns 0 for them (no division by it elsewhere: `hitChance` is never asked).
- `src/sim/salvage.js`:
  - `towPoint(tank, wreckKind): {x, z}`: `bodyRadius(tank) + RULES[wreckKind].bodyRadius + 0.6` metres straight behind the tank's heading.
  - `wreckValue(wreck, side): number` = `Math.round(RULES.cost[wreck.kind] * (wreck.side === side ? ownShare : enemyShare))`.
  - `deliveryPoint(match, side): {x, z}`: the HQ's front (`length/2 + 4` m along its heading), snapped with `nearestDrivable` (8 m) in the HQ's region; inside `deliverRadius` of the HQ centre.
  - `orderSalvage(match, side, ids, wreckId): {ok:true} | {ok:false, reason:'ended'|'invalid'|'blocked'|'unreachable'}`: own live salvage tanks with `tow === null` in `ids` (others ignored; none: `'invalid'`), wreck must be in `match.wrecks`; each gets `planRoute` to the wreck, `fetch = wreckId`, `auto = false`.
  - `orderAuto(match, side, ids, on: boolean): {ok:true, ids:number[]} | {ok:false, reason:'ended'|'invalid'}`: sets `auto = on` on own live salvage tanks (ids of tanks changed returned).
  - `stepSalvage(match): void`, called in `stepMatch` after the drive loop and before `stepCombat`; per live salvage tank in id order: pickup (within `bodyRadius(t) + bodyRadius(w) + TANK_RADIUS + pickupSlack` of a fetched wreck and no tow: remove the wreck from `match.wrecks`, `reblockWrecks(match)`, `tow = wreck`, `fetch = null`, `planRoute` to `deliveryPoint`, event `{type:'towed', id, wreck, side, kind}`); tow follow (`tow.x/z = towPoint`); delivery (loaded and within `deliverRadius` of own HQ centre: `match.money[side] += wreckValue`, `stats[side].salvaged += value`, tow cleared, event `{type:'salvaged', id, side, wreck, kind, value}`); a loaded tank with no path and outside the zone plans home again; a fetch whose wreck is gone clears `fetch`; auto (below).
  - `dropTow(match, tank): void`: called by `stepCombat` for a destroyed tank with a tow: the wreck goes back into `match.wrecks` at its `tow` position (nearest drivable within 6 m, else the tank's position), grid blocked again, event `{type:'dropped', id: tankId, wreck, x, z}`; no money.
  - `reblockWrecks(match): void`: `nav.speed.set(nav.baseSpeed)`, `blockCircle` for every wreck (`RULES[kind].bodyRadius + TANK_RADIUS`), `relabelRegions`.
  - Auto, only when `t.auto`, no tow, no fetch, no path, `match.time >= t.autoAt` (then `autoAt = match.time + AUTO_EVERY`, `AUTO_EVERY = 0.5`): candidates are wrecks not claimed by another live salvage tank of the side (`fetch === id`) and with no live enemy tank within `dangerRange` of the wreck (both sides see the whole island, so no line-of-sight test); sort by distance from the tank (tie: lower id); the first `planRoute` that succeeds becomes `fetch` (a failed wreck is skipped for this decision only, at most 3 route searches per decision); none: wait (`planRoute` to `deliveryPoint` when more than `deliverRadius` from the HQ, else stay). While fetching in auto, every `AUTO_EVERY` s the claim is dropped (route home) when an enemy comes within `dangerRange` of the wreck.
- `orderMove` on a salvage tank sets `auto = false` and `fetch = null` (a loaded tank still drives home when it arrives idle: documented rule). `orderBuy` accepts `'salvage'` (price `RULES.cost.salvage`, counts in `liveCount` and `RULES.unitCap`, spawns at the HQ via `spawnSpot`, which uses `RULES[kind].bodyRadius`). `stepDrive` gets `RULES[t.kind].speedFactor * (t.tow ? RULES.salvage.towSpeedFactor : 1)`. `drive.js` `KIND_CODE.salvage = 3`.
- `navgrid.js`: `buildNavGrid` ends with `nav.baseSpeed = Float32Array.from(nav.speed)` (after bases and props are blocked).
- `stats.js`: `createStats` entries `{destroyed, lost, shots, hits, bought, salvaged}`; an `'salvaged'` event adds `value` to `stats[side].salvaged`. `protocol.statsOf` sends `salvaged`.
- Protocol: client messages `{type:'salvage', ids, wreck}` (`wreck` a positive safe integer) and `{type:'auto', ids, on}` (`on` strictly `true|false`), `buy` accepts `kind: 'salvage'`; ids rules as for `move`. Tank tuple becomes `[id, side, kind, x, z, heading, turret, hp, mud, tow, auto]` with `tow` `null | [wreckId, wreckSide, wreckKind]` and `auto` `0|1`; `decodeTank` returns `tow: null | {id, side, kind}` and `auto: boolean`; `interp.js` unit objects carry both from the newer snapshot (not interpolated). `wrecks` in `full` exclude towed ones. `lobby.js` carries the two new orders out for a seated connection (`orderSalvage` failure `'blocked'|'unreachable'` answers `{type:'refused', reason, x, z}` at the wreck; `orderAuto` answers nothing) and the bot driver's order shapes accept the same two types.

- [ ] **Step 1: Write the failing tests** in `tests/salvage.test.js` (helper: a duel on `fixtureLevel()`, then place tanks and wrecks directly: `m.wrecks.push({id: 900, side: 1, kind: 'light', x, z, heading: 0, turret: 0}); blockCircle(...)`):
  - `'RULES.salvage values: cost 150, ownShare 0.30, enemyShare 0.50, towSpeedFactor < 1, hp equals light hp'`.
  - `'orderBuy salvage: costs 150, counts toward unitCap (cap refused at 8), spawns at the HQ'`.
  - `'orderAttack ignores a salvage tank; a lone salvage tank selection is invalid; it never fires; effectiveRange is 0'`.
  - `'orderSalvage: the tank drives to the wreck, picks it up, the wreck leaves match.wrecks and the grid cells around it drive again'` (speedAt near the old wreck > 0 afterwards; `reblockWrecks` keeps other wrecks blocked).
  - `'a loaded tank is slower by towSpeedFactor'` (distance in 3 s on open ground ratio 0.6 within 5 %).
  - `'after pickup it drives home itself and delivers: money += 30 for an own light wreck, 50 for an enemy light, 125 for an enemy heavy'`; `'stats.salvaged and the salvaged event carry the value'`; `'after delivery it waits at the base: no path, within deliverRadius'`.
  - `'killed while towing: the wreck is back in match.wrecks behind the tank, grid blocked, dropped event, no money'`; `'killed while idle: no dropped event'`.
  - `'two salvage tanks on auto pick different wrecks; the nearest first'`; `'auto skips a wreck with an enemy tank within dangerRange and waits at the base when none is left'`; `'a manual move turns auto off; orderAuto true switches it on; orderAuto ignores non-salvage and enemy tanks'`.
  - `'a fetch whose wreck was taken by the enemy salvage tank first clears and nobody is paid twice'`.
  - `'an unreachable nearest wreck: auto searches at most 3 routes per AUTO_EVERY and goes for the next'` (count `planRoute` through `m.plans` or by timing the step counter; spy by wrapping a wreck on an island cell enclosed by cliffs from the fixture).
  - `'orderSalvage and orderAuto refuse with ended once there is a result; the match ending mid-tow breaks nothing'`.
  - `'the same seed, orders and steps give the same match'` (two matches with a salvage run, compare tanks, money, wrecks).
  - Protocol: `'tank tuple carries tow and auto; decodeFull restores them; full wrecks exclude the towed one'`, `'parseClientMessage accepts salvage and auto, rejects on:"yes", wreck:0 and ids over MAX_IDS'`. `server_match.test.js`: `'a seated client salvage order and auto toggle reach the match; a refused salvage is answered'`. `interp.test.js`: `'tow and auto are carried through the buffer'`.

- [ ] **Step 2: Run** `node --test tests/salvage.test.js`. Expected: FAIL (`salvage.js` missing).

- [ ] **Step 3: Implement** per Interfaces. `stepMatch` order: steer, drive, `stepSalvage`, combat. `match.js` header: add a paragraph "Salvage" beside "Money and buying"; `admin_page.js`: `salvage: 'Salvage tank'` in `GROUPS`, `cost` already grouped.

- [ ] **Step 4: Run** `node --test tests/salvage.test.js` then `npm test 2>&1 | grep -E "^ℹ (pass|fail)"`. Expected `ℹ fail 0`. Run `node tools/balance.mjs 2` (still prints).

- [ ] **Step 5: Commit** `git add -A src server tests && git commit -m "feat: salvage tank: tow, deliver, auto mode, orders and messages"`.

---

### Task 4: Salvage tank model, buy picture and drawing the tow

**Files:**
- Modify: `tools/blender/kit/tanks.py`, `src/render/{tank_view,wear_stamp,health_bars}.js`, `src/audio/ambience.js` (`ENGINE_TOP.salvage = 7`), `src/ui/buy_panel.js` (`BUY_KINDS`, `LABEL`, `BUY_IMAGE`; no CSS change in this task), `tests/{tanks_kit,tank_pose,wear_stamp,buy_panel}.test.js`
- Create: `tests/tow_pose.test.js`, `assets/models/tank_salvage.glb`, `assets/models/tank_salvage_far.glb`, `assets/ui/tank_salvage.png`

**Interfaces:**
- Model `tank_salvage` + `_far` on the existing tank contract (header of `tanks.py`): nodes `hull` (tracked or wheeled recovery chassis, about 6.2 m long, 3.2 m wide, boxy cab, rear winch drum), `turret` (the crane base, origin on the turret ring), `gun` (the crane jib, child of `turret`, origin at the elevation axis), `muzzle` (empty at the hook, child of `gun`). Parts per `TANK_PARTS`: cab and crane painted (0/2/3), wheels/tracks (1), stowage and chains (4), hook and drum metal (5). Triangle `LIMITS` (3000, 600). Deterministic output.
- `tanks.py`: `KINDS = ["tank_light", "tank_heavy", "tank_salvage"]`, `SPECS`, `BUILDERS["tank_salvage"] = (salvage_hull, salvage_crane, salvage_jib)`, check-image layouts and `render_ui` (`assets/ui/tank_salvage.png`, 160 px, neutral paint) include it; header docstring updated.
- `tank_view.js`: `KINDS = ['light','heavy','salvage']`; `placeholderModel`, `hullSize` fallbacks and `tankModelNames()` know the kind (dimensions 6.2 x 3.2); `health_bars.BAR_ABOVE.salvage = 4.2`; `wear_stamp` `KIND_NAMES = ['unknown','light','heavy','salvage']`, `GAUGE/BAND/LENGTH` gain `salvage` (`1.2 / 0.6 / 5.8`).
- `towedPose(unit, drawn): {x, z, heading} | null` exported from `tank_view.js` (pure): for a unit with `unit.tow`, `towPoint` of the drawn position/heading (same formula as the sim: import `towPoint` from `src/sim/salvage.js`), heading = tank heading plus 0 (the wreck trails straight). `createTankView.update` draws a burnt wreck mesh (same builder as `setWrecks`) for every unit with `tow`, keyed by the wreck id, removed when the unit loses `tow` or dies; while towed it is not in `setWrecks`' list (the sim already excludes it).

- [ ] **Step 1: Write the failing tests.**
  - `tests/tow_pose.test.js`: `'towedPose is null without a tow'`; `'towedPose sits behind the tank by bodyRadius + wreck radius + 0.6 along its heading'` (tank at (100, 50) heading 0 light towing a heavy: x = 100 - (2.9 ... use RULES: salvage 3.1 + heavy 3.6 + 0.6 = 7.3)); `'it follows the heading'` (heading π/2).
  - `tests/tanks_kit.test.js`: add `tank_salvage` to the existing loops (file exists, nodes `hull/turret/gun/muzzle`, triangle limits, near and far pivots equal, side-paint parts only on 0/2/3/4/6); the muzzle-matches-RULES test skips `salvage` (it has no muzzle fields); a new test `'the salvage tank has a gun node that is the crane jib: the muzzle (hook) is above the hull and ahead of the turret ring'`.
  - `tests/wear_stamp.test.js`: `'KIND_NAMES covers drive.js KIND_CODE including salvage (3)'`.
  - `tests/buy_panel.test.js`: `'BUY_KINDS is light, heavy, salvage; every kind has a price in RULES.cost, a label and an image path that exists'`.

- [ ] **Step 2: Run** `node --test tests/tow_pose.test.js tests/tanks_kit.test.js tests/wear_stamp.test.js tests/buy_panel.test.js`. Expected: FAIL.

- [ ] **Step 3: Build the model and wire the kind.** Run `/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/blender/kit/tanks.py` (all kinds rebuild; light and heavy files must stay byte-identical: check with `git status --short assets` that only the three new files appear). Look at `shots/tanks/tank_salvage_view1.png` and the skirmish image: crane readable at game-camera distance, side paint visible in both side colours. Wire the JS side per Interfaces. If `shots/` is git-ignored leave it so.

- [ ] **Step 4: Run** the four test files, then `npm test 2>&1 | grep -E "^ℹ (pass|fail)"`. Expected `ℹ fail 0`.

- [ ] **Step 5: Commit** `git add -A tools/blender assets src tests && git commit -m "feat: salvage tank model, buy picture and towed wreck drawing"`.

---

### Task 5: Options bar, wreck and HQ taps, salvage buy button, wiring (sandbox and online)

**Files:**
- Create: `src/ui/options_bar.js`, `tests/options_bar.test.js`
- Modify: `src/input/selection.js`, `src/ui/buy_panel.js` (button layout only), `src/main.js`, `src/net/online_game.js`, `style.css`, `tests/{selection,gestures,buy_panel}.test.js` (the selection test file name: `ls tests | grep -i select`, extend it)

**Interfaces:**
- `src/ui/options_bar.js`:
  - `OPTION_DEFS: [{id, label, toggle: true, appliesTo(unit): boolean}]` with one entry `{id:'auto', label:'Automatic', toggle:true, appliesTo: (u) => u.kind === 'salvage'}`.
  - `optionButtons(units, defs = OPTION_DEFS): [{id, label, toggle, on, ids}]`: for each def with at least one applicable selected unit: `ids` the applicable units' ids, `on = ids.every(unit.auto)` (generally `defs[i].isOn?.(u) ?? u[def.id]`). Later unit kinds add a def; the bar code does not change.
  - `createOptionsBar(parent, {onToggle(id, ids, on)}): {element, update(selectedUnits)}`: `#options`, bottom centre, `role="toolbar"`, hidden without buttons, one `<button>` per descriptor with `aria-pressed`, `min-height/min-width: var(--tap)`. DOM written only on change. A tap calls `onToggle(id, ids, !on)`.
- `selection.tap({..., wrecks = [], wreckScreenOf})` returns additionally `{salvage: {ids, wreck}}`: only when the selection holds at least one own salvage tank and the tap hits no unit but a wreck disc (same `hitRadiusPx` rule via `reach`); `ids` are the selected salvage tanks only. Units may include HQ pseudo-units `{id: -1 - side, side, kind:'hq', hp}`: an enemy HQ tap with a selection returns `{attack: {ids, target: hqId}}` where `ids` are the selected tanks that have a gun (`hasGun`; none: returns `null`); an own HQ is skipped as a candidate (the tap falls through to the ground). `{attack}` for an enemy tank also drops gunless ids (none left: `null`). `selected` may hold ids of both kinds.
- The salvage buy button sits in the existing `#buy` group (three buttons); the layout must not overflow at 844 x 390 (reduce the group's gap or button width via the existing `--space` tokens, not a new tap size).
- Wiring (`main.js` sandbox `tap`, `online_game.js`): `units` passed to `selection.tap` = tanks plus both live HQs (screen position from the HQ centre at ground + 2 m, radius `width / 2` m); wrecks with `screenOf`; `r.salvage` → `orderSalvage` (sandbox) / `{type:'salvage', ids, wreck}` (online) with the move/refused cues and `tanks.showOrder` at the wreck; `r.attack` on an HQ → `tanks.showTarget`-style amber ring drawn at the HQ centre (`showOrder` position variant is acceptable); the options bar `onToggle('auto', ids, on)` → `orderAuto` / `{type:'auto', ids, on}`; the bar is updated every frame from the selected units (own units carry `auto` from the sim or the tuple). The buy button calls the existing `play.buy('salvage')` / online `{type:'buy', kind:'salvage'}`.

- [ ] **Step 1: Write the failing tests.**
  - `tests/options_bar.test.js`: `'no buttons for a selection without a salvage tank'`; `'Automatic is listed for a selection with a salvage tank and applies to the salvage tanks only (ids)'`; `'on only when every selected salvage tank is auto (two tanks, one on: off)'`; `'a def added to defs adds a button and the descriptor code is unchanged'` (pass a second def with `appliesTo: u => u.kind === 'light'`); `'a tap toggles to the opposite of the current state for all applicable ids'` (DOM test with a minimal stub or only the pure `nextState`; if the repo has no DOM stub, test `optionButtons` and export `toggleTarget(button): boolean`).
  - Selection tests: `'tap on an enemy HQ with a selection is attack with target -1 - side'`; `'tap on the own HQ is a ground move, not a select'`; `'a salvage tank among the selected is left out of an attack order; only salvage selected: null'`; `'with a salvage tank selected a tap on a wreck is {salvage:{ids: salvage ids only, wreck}}'`; `'with no salvage tank selected a wreck tap is a ground move'`; `'a tank under the tap beats a wreck under it'`.
  - `tests/buy_panel.test.js`: the three-button group builds (existing DOM-free helpers) and `buyStateInto(money, live, 'salvage', out)` states: ready at 150, short below, full at the cap.

- [ ] **Step 2: Run** `node --test tests/options_bar.test.js` and the selection test. Expected: FAIL.

- [ ] **Step 3: Implement** per Interfaces. CSS: `#options` fixed bottom centre (`left: 50%; transform: translateX(-50%); bottom: max(var(--edge), env(safe-area-inset-bottom))`), clear of `#buy` (bottom right) and `#select-all`/`#select-box` (bottom left); pressed state as `aria-pressed="true"` filled with `var(--you)`. Header comment of `selection.js` updated (rules for HQ, wrecks, gunless tanks).

- [ ] **Step 4: Run** the new tests and `npm test 2>&1 | grep -E "^ℹ (pass|fail)"`. Expected `ℹ fail 0`. Then look at it: start `node server/main.js`, open `http://localhost:<port>/?sandbox` (check the README for the port and the `tanky.sandbox` debug hooks): `node tools/screenshot.mjs` supports phone size 844x390 (read its header for options); capture one shot with a salvage tank selected and confirm the bar is centred and does not touch the buy or select buttons. Keep the shot out of git (`.superpowers` is for reports; do not add shots).

- [ ] **Step 5: Commit** `git add -A src style.css tests && git commit -m "feat: options bar with Automatic, taps on HQ and wrecks, salvage buy button"`.

---

### Task 6: Soot marks and the destroyed HQ's ruin and scorch

**Files:**
- Modify: `src/sim/{rules,combat,hq,match}.js`, `src/net/protocol.js`, `src/net/online_view.js`, `src/render/{wear_stamp,wear_map,terrain_view,combat_view,base_view}.js`, `src/main.js`, `src/net/online_game.js`, `src/admin/admin_page.js`, `tests/{wear_stamp,combat,hq,protocol,online_view,server_match}.test.js`

**Interfaces:**
- `RULES.soot = { factor: 1.3, hq: 14 }` (soot radius = `factor * bodyRadius(kind)`; the destroyed HQ's scorch radius in metres). Admin group "Wear".
- Sim: `match.soot: [{x, z, r}]`; each tank explosion (the dead loop in `stepCombat`, after `'destroyed'`) pushes one mark and the event `{type:'soot', x, z, r}`; an HQ at 0 hp pushes one mark with `r = RULES.soot.hq` and the same event. Salvaging a wreck never touches `match.soot`. Marks are never removed.
- Protocol: `full.soot: [[x, z, r]]` (rounded to 1/1000, like craters); `decodeFull` returns `soot: [{x, z, r}]`; the `'soot'` event passes through `roundDeep`.
- `wear_stamp.js`: `SOOT_CELL = 1` (metres per texel), `createWearGrid` gains `soot: {nx, nz, data: Uint8Array(nx * nz)}` over the same bounds and `soots: []`; `stampSootNow(grid, x, z, r)` pushes to `soots` and writes `max(existing, round(255 * profile))`, profile 1 inside 0.6 r falling smoothly to 0 at `1.3 r`, the outline wobbled by hashes of the position snapped to 1/1000 (as `craterShape`), `grid.sootDirty = true`; `sootAt(grid, x, z): number` (0..255, bilinear); `restampAllTracks` leaves soot untouched and sets `sootDirty`; `clearWear` empties soot and `soots`.
- `wear_map.js`: second texture `uSoot` (`THREE.RedFormat`, `UnsignedByteType`, linear filter) uploaded whole when `sootDirty` (soot events are rare); uniforms `uSoot`, `uSootGrid` (minX, minZ, cell); `stampSoot(x, z, r)`; `restampAll` marks it dirty so a lost WebGL context restores it; `stats()` unchanged. `terrain_view.js`: darken the ground colour by `soot * 0.65` towards near-black (burnt, no relief) and cut wetness; drawn under craters.
- `combat_view.js`: `onEvents` handles `'soot'` through its own `createCraterLedger()` instance; `syncSoot(list)` stamps those not yet in the ground (used after every full state, via `createSceneSync.apply` with `f.rebuild`); `reset()` forgets them. The explosion effect for `'destroyed'` with `kind: 'hq'` is the tank one at scale 2.5.
- `base_view.js`: `setRuin(side, on)` and `update(hqHp)` (hp `<= 0` = ruin): the building's material `uChar` is set to 1 (as the wrecks), the model sinks 0.6 m and tilts 0.04 rad; called from the sandbox match loop and `createSceneSync.apply` (full state and snapshots carry `hq`).

- [ ] **Step 1: Write the failing tests.**
  - Sim (`tests/combat.test.js`): `'a destroyed tank adds one soot mark at its place with r = soot.factor * bodyRadius and a soot event'`; `'salvaging the wreck leaves the soot'` (use Task 3's helpers); `'a destroyed HQ adds one soot mark of RULES.soot.hq'`; `'a tank dying while towing adds exactly one mark (its own), not one for the load'`.
  - `tests/wear_stamp.test.js`: `'stampSootNow darkens texels within 1.3 r of the centre and nothing beyond'`; `'the same (x, z, r) gives identical soot bytes; two different positions differ in outline'`; `'restampAllTracks and a later crater leave the soot in place'`; `'clearWear empties soot'`; `'two soot marks overlapping keep the maximum'`.
  - Protocol/online: `'full carries soot tuples and decodeFull returns objects'`; `tests/online_view.test.js`: `'a full state calls combat.syncSoot with every mark; a second identical full state stamps no duplicate (ledger)'`; `'a soot event stamps once'`.
  - `tests/server_match.test.js`: `'a client joining mid-match receives the soot of earlier explosions in its full state'`.

- [ ] **Step 2: Run** `node --test tests/wear_stamp.test.js tests/combat.test.js tests/protocol.test.js tests/online_view.test.js`. Expected: FAIL.

- [ ] **Step 3: Implement** per Interfaces (shader edits are small: one `texture2D(uSoot, ...)` sample next to the `uWear` sample).

- [ ] **Step 4: Run** the four files, then `npm test 2>&1 | grep -E "^ℹ (pass|fail)"`. Expected `ℹ fail 0`. Then a visual check at 844x390 with the sandbox (`tanky.sandbox` hooks: place tanks, destroy one by `m.tanks[k].hp = 0`-equivalent via a debug shot, or fight): soot visible, still there after the wreck is towed away, ruin and scorch after an HQ is shot to 0.

- [ ] **Step 5: Commit** `git add -A src tests && git commit -m "feat: permanent soot marks per explosion, HQ ruin and scorch"`.

---

### Task 7: HQ HUD, alert, end screen, hints and How to play

**Files:**
- Create: `tests/copy.test.js`
- Modify: `src/ui/{match_hud,moments,health_bars,awareness,edge_markers,hints,how_to_play,play_overlay}.js`, `src/audio/cues.js`, `src/main.js`, `src/net/online_game.js`, `style.css`, `tests/{match_hud,moments,health_bars,awareness,hints,cues,play_overlay}.test.js`

**Interfaces:**
- `health_bars.js`: `hqBarInto(hq, targeted, out): out` with `out.visible = hp < RULES.hq.hp || targeted`, `out.share = hp / RULES.hq.hp`, `out.low = share <= 0.25`; `targeted` = some selected tank has `target === hq.id`. A wide bar (`BAR_BOX` x 2.5) 7 m above the HQ's ground, drawn by `createHealthBars` for both HQs through the same project/avoid path; hidden at 0 hp.
- Match HUD middle: the slots Task 1 freed hold two HQ health meters (yours left, enemy's right, `RULES.hq.hp` full, filling shrinks as damage comes; `aria-label` "Your base" / "Enemy base"), the clock between them; `update({time, hq, side, result, units, stats})` where `hq` is `[hp0, hp1]` (from `match.hqs` or the snapshot's `hq`). `reasonText` strings from Task 2 stay.
- `moments.js`: `update(t, side, result, hqHit)`; line `'hqHit'`: "Your base is under attack" shown for the existing line duration, at most once every `HQ_ALERT_GAP = 10` s of match time. `endStats(stats, side)` rows: Tanks destroyed, Tanks bought, Hit rate, **Salvage earned** (`stats.salvaged`, whole units).
- `awareness.js`: new kind `'hq'` (priority after `'hit'`): own-HQ `'hit'` events with `damage > 0` raise it at the HQ position, edge marker label "Your base is under attack" (`edge_markers.LABEL.hq`; style `#edge-markers [data-kind="hq"]`, a diamond in `var(--enemy)`). `cues.js`: own-HQ hit fires `hq_hit` using the existing sound `cue_plateau_lost` and the `long` haptic, at most once per `HQ_ALERT_GAP`; remove the unused `plateau_*` entries.
- `hints.js`: replace the old `plateau` slot with `base`: "Destroy the enemy base to win" after `BASE_AFTER_S = 120` s of match time; add `salvage`: "Buy a salvage tank to tow wrecks home for money", shown when a wreck lies on the map and the player has no salvage tank; `frame(now, selectedCount, enemyVisible, wrecksLying, haveSalvage, time)`; `HINT_ORDER` updated.
- `how_to_play.js`: goal line "Destroy the enemy base. If 15 minutes run out first, the side whose base took more damage loses."; card "The points" becomes "The base" ("Tap the enemy base to attack it. You must see it to hit it."); new card "Salvage" ("Wrecks are worth money. A salvage tank tows one home to your base. Tap Automatic to let it work alone."); each with a small `svg()` drawing in the existing `.htp-*` classes; the card grid still fits 844 x 390 without scrolling (merge the "Rings" legend into a one-line note under the cards if it does not).

- [ ] **Step 1: Write the failing tests.**
  - `tests/health_bars.test.js`: `'hqBarInto is hidden at full hp and not targeted, visible when damaged or targeted, share and low'`.
  - `tests/moments.test.js`: `'hqHit raises the line, and not again within 10 s'`; `'endStats rows are destroyed, bought, hit rate, salvage earned (no score, no points)'`.
  - `tests/awareness.test.js`: `'an own HQ hit raises an hq marker at the HQ when it is out of view; an enemy HQ hit raises none; hit kind keeps priority'`.
  - `tests/cues.test.js`: `'own HQ hit fires hq_hit once per 10 s; an enemy HQ hit and a destroyed hq do not fire tank_lost'`.
  - `tests/hints.test.js`: `'base hint after 120 s, salvage hint only with a wreck lying and no salvage tank'`.
  - `tests/match_hud.test.js`: `'the meters show hp shares per side from the viewer's side'`.
  - `tests/copy.test.js`: `'no player-facing copy names the computer opponent'`: collect every string from `HINTS`, `HOW_TO_PLAY` (text, title), `ROLES`, the how-to goal line (export it as `GOAL`), `reasonText` for every reason and both viewpoints, `REASONS` of `play_overlay`, `moments` lines, `options_bar` labels, `edge_markers` labels; assert none matches `/\b(bot|computer|AI)\b/i`.

- [ ] **Step 2: Run** `node --test tests/copy.test.js tests/health_bars.test.js tests/moments.test.js`. Expected: FAIL.

- [ ] **Step 3: Implement** per Interfaces; keep the DOM writes change-only as the neighbouring code does.

- [ ] **Step 4: Run** the new tests and `npm test 2>&1 | grep -E "^ℹ (pass|fail)"`. Expected `ℹ fail 0`. Visual check at 844 x 390 (sandbox and one online match): the HQ meters and clock fit, the HQ bar appears when the enemy HQ is targeted, How to play has no scroll, the end card shows the base reasons.

- [ ] **Step 5: Commit** `git add -A src style.css tests && git commit -m "feat: HQ health bars and meters, base alert, end texts, hints and How to play"`.

---

### Task 8: The bot: salvage, base attack, defence

**Files:**
- Modify: `src/sim/bot.js`, `tests/bot.test.js`, `tests/lobby_bot.test.js`, `server/lobby.js` (only if the driver needs the new order shapes: Task 3 already adds them)

**Interfaces:**
- `createBot(side, {seed})` order shapes gain `{type:'auto', ids, on}` (and nothing else new: the bot salvages only through auto mode, exactly as a player does).
- New constants (top of `bot.js`, one line each): `SALVAGE_AFTER = 20` s (earliest first salvage buy), `SALVAGE_MAX = 2`, `STRIKE_MIN = 3` (combat tanks to start the base attack), `STRIKE_AT = 240` s (attack with at least 2 once the match is this old), `GUARD = 1` (combat tanks that stay home), `DEFEND_FOR = 15` s, `HQ_DEFEND_R = 90` m.
- Behaviour, all read from what a player sees (tank positions and hp, `match.hqs` hp, wrecks, money, clock):
  1. Buying: the first purchase is a salvage tank (once `money >= RULES.cost.salvage`, `match.time >= SALVAGE_AFTER`, none alive, cap not full); a second only when at least 3 wrecks lie on the map; otherwise the existing light/heavy mix. The newly appeared salvage tank gets `{type:'auto', ids:[id], on:true}` at the next think.
  2. Base attack: when it has `STRIKE_MIN` combat tanks (or `STRIKE_AT` and at least 2), all combat tanks except the `GUARD` nearest its HQ get `{type:'attack', ids, target: hqId(foe)}` (re-issued when a tank is idle, halted or lost its target; never re-sent to a tank still on its way). Existing focus fire still wins for any tank with an enemy tank in range and the existing retreat rule stays.
  3. Defence: when its HQ's hp is lower than at the previous think, for `DEFEND_FOR` s every combat tank (including the strike group) attacks the enemy tank nearest to its HQ within `HQ_DEFEND_R` (none: moves to a slot in front of its HQ, jittered), then resumes the base attack.
  4. Before the first strike the combat tanks hold a loose group in front of the HQ toward the island centre (replacing the Task 1 midpoint contest) so early fights happen near home.
  - Deleted: the ring contest/flank/hold roles that Task 1 kept, `SAFE_NEAR`, `FLANK_*`, `HOLD_LEASH`, `JITTER.flank/contest/hold` entries that become unused.

- [ ] **Step 1: Write the failing tests** (`tests/bot.test.js`, helper `playBots(level, seed, seconds)` existing or added: two bots through `createBotDriver`, `orderMove/orderAttack/orderAuto/orderBuy`):
  - `'the first purchase is a salvage tank, bought only after SALVAGE_AFTER, and it is set to auto at the next think'`.
  - `'it never buys a second salvage tank with fewer than 3 wrecks lying'`.
  - `'with STRIKE_MIN combat tanks it orders an attack on the enemy HQ (target hqId(foe)) from all but GUARD tanks'`.
  - `'a tank that already has the HQ as target is not re-ordered'`.
  - `'when its own HQ loses hp it sends combat tanks against the nearest enemy tank within HQ_DEFEND_R, then back to the base attack after DEFEND_FOR'`.
  - `'it never issues an order the match would refuse for gunless tanks: attack orders list no salvage ids'`.
  - `'determinism: the same seed gives the same orders'` and `'it never reads the enemy's routes or targets'` (keep the existing guard test).
  - `tests/lobby_bot.test.js`: `'a bot match on fixtureLevel reaches a result within matchTime + 1 s without errors and the bot salvaged at least once or had no wreck to salvage'` (assert `stats[1].salvaged >= 0` and no exception).

- [ ] **Step 2: Run** `node --test tests/bot.test.js`. Expected: FAIL.

- [ ] **Step 3: Implement** per Interfaces; update the long header comment of `bot.js` (what it may do, buying, roles) to the new behaviour and remove the three-point text.

- [ ] **Step 4: Run** `node --test tests/bot.test.js tests/lobby_bot.test.js` then `npm test 2>&1 | grep -E "^ℹ (pass|fail)"`. Expected `ℹ fail 0`. `node tools/balance.mjs 4` prints wins, reasons (now `base`, `damage`, `draw`) and lengths; note the numbers in the commit body, do not tune here.

- [ ] **Step 5: Commit** `git add -A src server tests && git commit -m "feat: bot buys and automates a salvage tank, attacks the base and defends its own"`.

---

### Task 10: HQ rocket defence (owner, 6 December 2026: "kleine raketinstallatie, niet heel veel damage")

Runs after Task 8 and before Task 9.

**Files:**
- Modify: `src/sim/rules.js`, `src/sim/hq.js`, `src/sim/combat.js` (or a small `src/sim/hq_defence.js` if combat.js grows too long), `src/net/protocol.js` (only if the HQ's shot needs a field the shell events do not carry), `src/admin/admin_page.js` (`hq` group already exists), the base builder in `tools/blender/kit/` (a small launcher on the roof as its own node, near + `_far`, boxes still matching), the base view in `src/render/`, `tests/hq.test.js`

**Interfaces:**
- `RULES.hq.defence = { range: 35, damage: 8, reload: 2.5, muzzleHeight: 6 }` (starting values; a light has 110 HP, so about 14 hits; the light's 30 m range means it takes fire on its approach).
- Each live HQ auto-fires at the nearest live enemy tank (any kind, salvage included) within `range` of its footprint (`hqGap`) and in line of sight from the launcher point (`canSeeBase` logic reversed, or the existing tank sight check from a point at `muzzleHeight`). It never fires after its HP reaches 0.
- Shots use the normal shell flow and the normal hit chance (distance, cover, moving dodge, 10 % floor) with `match.rng`, so the sim stays deterministic. Events carry `from: hq.id`; stats count HQ kills as kills by that side.
- Look: the launcher turns toward its target; the shot reads as a small rocket (a short bright streak with a thin smoke trail if cheap, else the existing tracer in a different colour) and a small blast. Step 3's rocket tank will reuse or replace this look.

- [ ] **Step 1: Write the failing tests** in `tests/hq.test.js`:
  - `'the HQ fires at an enemy tank within RULES.hq.defence.range and sight, at most once per reload'`.
  - `'the HQ does not fire at a tank out of range, out of sight, own side, or after it is destroyed'`.
  - `'HQ shots are deterministic per seed and deal RULES.hq.defence.damage per hit'`.
- [ ] **Step 2: Run** `node --test tests/hq.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** per Interfaces; Blender launcher node and its view turning; rebuild with `/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/blender/kit/<base builder>.py` and `node tools/write_sizes.mjs`.
- [ ] **Step 4: Run** `npm test 2>&1 | grep -E "^ℹ (pass|fail)"`. Expected: `ℹ fail 0`. One screenshot at 844x390 of the HQ firing at an attacker, for the report.
- [ ] **Step 5: Commit** `git add -A src tests tools assets && git commit -m "feat: HQ rocket defence"`.

---

### Task 11: The tow follows like a trailer, the crane turns to its load, a cable (owner, 6 December 2026)

**Owner:** "draait de kraan netjes mee met het te slepen item?" / "ik zag dat de tank achter de salvager niet volgt, maar soort van vastgeplakt zit, dat ziet er heel raar uit in bochten." / cable: "ja, met kabel".

Today the towed wreck is fixed straight behind the tank (`towPoint`: heading copied from the tank), so it swings rigidly in a turn, and the crane (the `turret` of a gunless tank) always points forward over the cab (`combat.js` gunless branch), with nothing joining hook and wreck.

**Files:** `src/sim/salvage.js`, `src/sim/combat.js` (gunless turret line), `src/sim/rules.js` (+ admin `GROUPS` already covers `salvage`), `src/net/protocol.js` (tow tuple), `src/net/online_view.js`/`interp.js` (tow pose interpolation), `src/render/tank_pose.js` (`towedPose`), `src/render/tank_view.js` (crane pitch, cable), tests `tests/salvage.test.js`, `tests/tow_pose.test.js`, `tests/protocol.test.js`.

**Design:**
1. **Trailer in the sim.** `t.tow` gains `x, z, heading` (the wreck's own pose). The hitch `H` is the hook point behind the tank: `tank - dir(heading) * (bodyRadius(tank) + RULES.salvage.hookReach)`. Each step the wreck centre `W` is pulled after `H` at a fixed distance `L = RULES[wreck.kind].bodyRadius + TOW_GAP`: `W = H + normalize(W - H) * L` (if `|W - H|` is 0, use straight behind); `tow.heading = atan2(H.z - W.z, H.x - W.x)`. Pick-up sets `W` straight behind (today's `towPoint`). The tow pose is what gets blocked/unblocked on the grid and where the load drops (death, end, delivery check) instead of `towPoint`. Deterministic, no allocation per step beyond today's.
2. **Crane turns to the load.** For a salvage tank with `tow`, the turret target is the bearing from the turret ring to `W` (about `heading + π`, following the wreck in turns) at `turretRate`; without a load it follows the hull as today. `matchBusy` stays true while towing (already), so it settles.
3. **Network.** Tow tuple becomes `[id, side, kind, x, z, heading]` (r2/r3 like tanks). `decodeTank` reads it; the client interpolates the tow pose like a tank pose (snap/extrapolate rules in `interp.js`), and `towedPose(unit)` returns the interpolated tow pose instead of computing it. Old 3-element tuples need no support (server and page deploy together).
4. **Drawing.** The jib (`gun` node) pitches down while towing so the hook (`muzzle`) hangs over the wreck's front; the wreck's front end lifts slightly (pitch about 6°, `RULES.salvage` not needed: a render constant). A **cable**: one thin dark cylinder (or line) from the `muzzle` world position to the wreck's front hitch point, reposed every frame with reused vectors and one shared geometry/material (no per-frame allocation, disposed with the towed mesh). Visible at game-camera zoom on a phone, not a thick bar.
5. New tunable `RULES.salvage.hookReach` (metres behind the hull edge, start at the jib's reach from `tanks.py` SPECS, about 2.5) shows on the admin page.

**Tests (first):**
- `salvage.test.js`: `'in a turn the towed wreck lags: its heading differs from the tank heading during the turn and returns to it on a straight'`; `'the wreck keeps distance L from the hitch every step'`; `'the load drops at the trailer pose, not straight behind'`; `'while towing the crane turns towards the wreck; without a load it follows the hull'`; full state restores tow x/z/heading.
- `protocol.test.js`: tow tuple has 6 entries and round-trips.
- `tow_pose.test.js`: updated to the interpolated tow pose.

**Acceptance:** `npm test` `ℹ fail 0`; a short phone screenshot series (844 x 390) of a salvage tank towing through a turn: wreck trails like a trailer, crane points back at it, cable visible. Commit `feat: tow follows like a trailer, crane turns to its load, tow cable`.

---

### Task 9: Whole-step check, balance tool, docs

**Files:**
- Modify: `tools/balance.mjs`, `README.md`, `GAME_DESIGN.md` (rules sections only), `docs/polish/DEFERRED.md` (one line: the capture-point work is superseded), `tests/balance.test.js`

**Interfaces:** none new. `tools/balance.mjs` table columns: wins 0/1, reasons (`base`, `damage`, `draw`), length, bought light/heavy/salvage per side, money salvaged per side; its header comment describes the new match rules.

- [ ] **Step 1: Write the failing test** in `tests/balance.test.js`: `'balance table has reasons from {base, damage, draw} only and a salvaged column'` (run the tool's exported function for 2 seeds on `island_03` if the file exports one, else assert on its stdout via `child_process` for `node tools/balance.mjs 2`).

- [ ] **Step 2: Run** `node --test tests/balance.test.js`. Expected: FAIL.

- [ ] **Step 3: Implement** the table change; README: the rules section (win by destroying the HQ; 15 minutes, most damaged base loses; salvage tank; `RULES` and `?admin`); no mention of the computer opponent beyond what the README already says about the test hook. `GAME_DESIGN.md`: replace capture-point rules with the new ones in the rule sections only.

- [ ] **Step 4: Full verification.**
  - `npm test 2>&1 | grep -E "^ℹ (pass|fail)"` shows `ℹ fail 0`.
  - `node tools/balance.mjs 4` runs on all three islands.
  - Online smoke: `node server/main.js` (port in README), open the page twice (or `playBot`), buy a salvage tank, let a wreck appear, watch it tow, deliver, money rises by the share; shoot the enemy HQ to 0: result card, ruin and soot; reload mid-match: HQ hp, soot, tow and auto state come back. Capture screenshots with `tools/screenshot.mjs` at 844x390 for the report only.
  - `grep -rniE "capture_points|scoreTarget|incomePerPoint|plateau" src server tools tests index.html` finds nothing.

- [ ] **Step 5: Commit** `git add -A tools README.md GAME_DESIGN.md docs/polish tests && git commit -m "docs: salvage step 1 rules, balance table"`.

---

## Self-review (done)

- **Spec coverage.** Rings out: Task 1. HQ HP, attack, win, matchTime 900, most-damaged, tie draw, income, elimination gone, duelStart: Tasks 1-2. Salvage kind, cost, stats, cap, tow, wreck leaves `match.wrecks`, delivery zone 12, shares 0.30/0.50, drop on death, drive home, wait: Task 3. Auto mode, claims, danger range, wait, manual off: Task 3. Options bar with Automatic, built for more buttons: Task 5. Model and buy picture: Task 4. Soot in wear map, full state, restampAll, HQ ruin and scorch: Task 6. HP bar, alert, edge marker, end text, hints, How to play: Task 7. Bot buys, auto, attacks, defends, unannounced: Tasks 7-8. Online validation, full state and snapshot fields: Tasks 2, 3, 6. RULES and admin: every task that adds a value lists its `GROUPS` entry. Tests and balance tool: Tasks 1, 9.
- **Types.** `hqId`/`isHqId`/`targetOf`/`hqGap` (Task 2) are used by Tasks 5 and 8 with the same names; `towPoint`, `wreckValue`, `deliveryPoint`, `orderSalvage`, `orderAuto`, `reblockWrecks`, `dropTow` (Task 3) are used by Tasks 4, 6 and 8; `tow` and `auto` unit fields match across protocol, interp, options bar and tank view; `hasGun` (Task 3) is used in Task 5.
- **Proportion.** Signatures, assertions and values only; the plan is about two thirds the length of the code it commissions and does not carry bodies.

## Execution handoff

Plan saved to `docs/superpowers/plans/2026-12-06-salvage-step1.md`. The owner's memory notes ask for Sonnet implementers and reviewers, one task at a time, ff main and push after each reviewed task; follow that. Tasks 1 to 3 are strictly sequential; Task 4 (Blender and view) may run any time after Task 3; Tasks 5, 6 and 7 follow Task 4; Task 8 needs Tasks 2 and 3; Task 10 (HQ defence) follows Task 8; Task 9 is last.
