# 06 Workshop: the extra tank building (level 1 Bison, paid upgrade to level 2 for the HIMARS)

**Size:** L. **Model:** Opus (generalises the build queue, doors, spawn spot and repair from "the HQ of a side" to "a building", and teaches the bot to place it).
**Depends on:** 08 (kinds with `buyAt` and `needLevel`), 09 (structures and placement). **Needed by:** 01 HIMARS (built here, level 2).

## Goal

Owner (7 December 2026): "extra tankbuilding bijgebouw kopen. Voor de grote tank moet je een nieuwe gebouw kopen en plaatsen. Dit kan in de buurt van de basis. zelf kiezen, zelf plaatsen. Alleen als je dit gebouw hebt kun je meer geavanceerde eenheden maken zoals de grote tank, of de HIMARS. Deze eenheden komen uit dit gebouw, en repareren hier ook."

The earlier spec (2026-12-06-salvage-economy-design.md) already had "a tank factory the player places himself, one per side, level 1 unlocks the heavy, an upgrade to level 2 unlocks the rocket tank". The owner decided on 7 December 2026 to keep that: "ik wil die fabrieks upgrade wel, ik wil die upgrade trouwens wel visueel kunnen zien aan het gebouw." So: **Workshop level 1 unlocks the Bison; a paid upgrade to level 2 unlocks the HIMARS (Scorpion), and the upgrade is visible on the building.** Only the Bison and the HIMARS need the Workshop (owner: "akkoord"); the marines, the buggy and the Mule stay at the HQ.

## Player-facing behaviour

- **Buying it:** [Build] → the Workshop card (picture, "Workshop", 300) → placement (story 09) within `build.radius` of the HQ. Max 1 per side. It rises over 30 s.
- **Locked buttons:** until the side has a finished Workshop, the Bison button shows a small lock and the line "Needs Workshop" under the price, greyed (`data-state 'locked'` in `src/ui/buy_panel.js`). The HIMARS button (story 01) says "Needs Workshop" with no Workshop and **"Needs Workshop upgrade"** with a level-1 Workshop (an upgrade still under way counts as level 1). A tap on a locked button gives the refused cue; with no Workshop it briefly flashes the [Build] button, with a level-1 Workshop it selects the Workshop so [Upgrade] shows. This is the earlier spec's "locked buttons show a lock and the building they need".
- **The upgrade:** tap the finished level-1 Workshop: the options bar shows **[Upgrade · 200]** (greyed with the reason when money is short or an upgrade is running). The money is taken at once. The upgrade takes **20 s** (`upgradeTime`). **The Workshop keeps working meanwhile:** the Bison queue and the repair door run as usual; only the HIMARS stays locked until it is done. It can be attacked during the upgrade (the money is lost if it falls). When done: a moments line "Workshop upgraded: Scorpion ready" and `cue_button`; the HIMARS button unlocks. Level 2 is the last level.
- **What the owner sees (the upgrade is visible on the building):** level 1 is a low hangar with an empty fenced yard strip along one side. During the upgrade the yard strip gets scaffolding, an annex bay rises there from the ground (the same rise as story 09's construction, but only on the annex, driven by `upgrade` 0..1), a crane arm swings over it and a thin progress bar shows over the Workshop. Level 2 keeps: **a second hangar bay (the annex), a rack of three rocket tubes on the roof pointing up, a taller gantry crane with a red lamp, and a pennant in the side colour on the roof.** The enemy sees all of it once it has seen the building (the level is in the structure tuple), so a level-2 Workshop warns that a Scorpion may come.
- **Where they come from:** a Bison or HIMARS bought at the bottom-right buy panel is queued **at the Workshop** and drives out of the Workshop's big door. Light, buggy, salvage and marines keep coming from the HQ. The two buildings build **in parallel**: each has its own queue (one unit at a time each). The buy buttons show the count queued and the build bar per kind, as today; a small building badge on each button (HQ or Workshop icon) says where it comes from.
- **Selecting the Workshop** (tap it): ring round the footprint, a health line and "Building: Bison 60 %" / "Queue: 2", and [Upgrade · 200] at level 1 ("Upgrading 40 %" while it runs, nothing at level 2). The Workshop itself **cannot be repaired** (owner: buildings cannot be repaired). The buy panel stays the one place to buy (no second set of buy buttons; simpler on a phone).
- **Repair of units:** a damaged Bison or HIMARS gets [Repair] as today, and it **costs money per hp** (story 07: Bison 0.81 per hp, Scorpion 2.17 per hp). It drives to the **Workshop's** repair door, not the HQ's. Other kinds keep using the HQ's door. With no Workshop (destroyed), [Repair] on a Bison or HIMARS is refused with the line "Needs Workshop" (owner: default accepted).
- **Losing it:** the Workshop can be attacked like any building. When it is destroyed: its queue is cleared and the money of units **not yet started** comes back; the unit in progress is lost; **the level is lost too**: a new Workshop starts at level 1 and needs the upgrade again (300 + 200). Bison/HIMARS buttons lock again. Units already out stay. A new Workshop can be placed (no extra price penalty).
- **Feedback:** "Workshop ready" line under the clock when it finishes and "Workshop upgraded: Scorpion ready" when the upgrade finishes (moments line, `src/ui/moments.js` `TEXTS`), with `cue_button`. "Your Workshop is under attack" from story 09.

## RULES

| Path | Default | Limit | Admin group | Explanation |
|---|---|---|---|---|
| `structure.workshop.hp` | 900 (1100 at level 2) | more than 0 | Workshop | Health of the Workshop. The HQ has 1500. Higher: harder to raid. |
| `structure.workshop.cost` | 300 | more than 0 | Workshop | Price to place it. With 200 to start and 2 a second, the first Workshop comes after about 50 s of saving (sooner with salvage). |
| `structure.workshop.buildTime` | 30 | at least 0.5 | Workshop | Seconds it takes to rise after placing. |
| `structure.workshop.upgradeCost` | 200 | more than 0 | Workshop | Price of the upgrade to level 2 (the HIMARS unlock). A first Scorpion costs 300 + 200 + 300 = 800 in all. |
| `structure.workshop.upgradeTime` | 20 | at least 0.5 | Workshop | Seconds the upgrade takes. The Workshop keeps working meanwhile. |
| `structure.workshop.upgradeHp` | 200 | 0 or more | Workshop | Health the annex adds at level 2 (max and current; the damage taken stays taken). |
| `vision.workshop` | 40 | 0 or more | Vision | Metres it sees round itself once built. |
| `buildQueueMax` | 5 | whole number, at least 1 | Build queue | Unchanged, now **per building**. |

Footprint (table, not RULES): `length 14, width 12, height 5`, `cap 1`, `near: ['hq']`. The footprint is the same at both levels: the level-1 model leaves a 14 x 4 m fenced yard strip along one side, and the level-2 annex fills exactly that strip, so an upgrade never needs new room and never changes the grid or the placement checks. The doors are in `doors.js` (below).

`RULES.cost.heavy` (250) and `RULES.buildTime.heavy` (15) stay. The Bison is no longer buyable at the HQ: that is a balance change at the start of the match (no Bison before about minute 2); the owner accepted it. The first HIMARS comes about minute 5 (Workshop, then 200 for the upgrade, then 300).

## Sim changes

### Where a kind is built

`KINDS[kind].buyAt` and `needLevel` (story 08): set `heavy: {buyAt: 'workshop', needLevel: 1}`. Story 01 adds `artillery: {buyAt: 'workshop', needLevel: 2}`. `needLevel` is 1 for every kind bought at the HQ (nothing needed).

### Build queues per building

Today `match.build[side] = {queue, left, ready, exitId, dockId, repairId, repairSeq, roomId}` (src/sim/build.js `createBuild`), tied to the HQ site of the side. Change to one record per **building**:

- Keep `match.build[side]` as the HQ's record (so old code and the protocol stay simple).
- Add `structure.build = {queue, left, ready, exitId, repairId, repairSeq, roomId}` on a workshop structure (no `dockId`: salvage still delivers at the HQ).
- `orderBuy(match, side, kind)` (match.js): choose the record by `KINDS[kind].buyAt`. If it is `'workshop'` and the side has no finished, live workshop **of at least `needLevel`**: refuse `'locked'` (new reason, checked after `'kind'`, before `'cap'`). `RULES.unitCap` counts live units plus queued and ready units **of both buildings** (`pendingCount` sums both). `'queue'` checks the chosen building's queue only.
- `stepBuild(match, spawnSpot, makeRoom)`: loop over the HQ records and every live workshop's record with the same code. Factor the per-record body into `stepBuildRecord(match, side, rec, site, spawnSpot, makeRoom)`; `site` is the HQ base site or the workshop structure (both have `x, z, heading, length, width`).
- On workshop destroyed (`damageStructure` in story 09 calls a hook): refund `RULES.cost[k]` for every kind in `queue` except `queue[0]`, plus every kind in `ready` (finished but not out yet: refunded too, default), and clear the record. A unit mid-exit (`exitId`) keeps driving out (its tank exists).

### The upgrade: `orderUpgrade(match, side)`

New in `src/sim/structures.js`. Refusals in this order, nothing changes: `'ended'`; `'invalid'` when the side has no finished, live workshop; `'max'` when it is already level 2 or an upgrade is running (`upgrade > 0`); `'money'` when it cannot pay `upgradeCost`. On success: pay, set `upgrade` to a tiny positive start value and event `{type: 'upgrading', id, side}`. In `stepMatch` next to the construction step: a workshop with `0 < upgrade < 1` gains `SIM_DT / upgradeTime`. At 1: `level = 2`, `upgrade = 0`, `hp += upgradeHp`, `maxHp += upgradeHp`, event `{type: 'upgraded', id, side, level: 2}` (sent like `finished`: to the enemy only once the building is seen). If the workshop is destroyed meanwhile, nothing is refunded. No rng. The Workshop's build queue and repair queue are untouched by it.

### Doors

`src/sim/doors.js` has one `DOORS` list in the HQ's local frame. Make it a table per building type: `DOORS = { hq: [...as today...], workshop: [ {name: 'build', ...}, {name: 'repair', ...} ] }`, and `doorPlane(site, i, type = 'hq')`. `DOOR_COUNT` and `doorWanted(tanks, out)` index flags by `side * DOOR_COUNT + door`: change the key to `(buildingIndex, door)`. Simplest: `tank.exit.building` = the structure id (or null for the HQ), and the view keeps flags per building in a Map (`doorWanted` returns `Map<buildingKey, flags[]>` or fills per-building arrays). Update `src/render/base_view.js` users of `doorWanted`/`newDoorFlags` and the new `structure_view.js`.

Workshop door layout (local frame, u along heading, v across; match the model in `tools/blender/kit/buildings.py`): `build` door in the front wall (u = +7, v = 0, face 0, width 6), `repair` door in the side wall (u = -2, v = -6, face -PI/2, width 5).

**Door apron (from story 09):** `structures.js` `canPlace` keeps every new footprint (plus `build.minGap`) at least `APRON` (10 m) from the point `DOOR_OUT` (6 m) in front of each HQ door, so no building blocks a door. The Workshop's two doors need the same apron: extend that check to the doors of every own finished or rising Workshop (via `doorPlane(site, i, 'workshop')`), and test that a turret cannot be placed in front of the Workshop's build or repair door.

### Spawn spot

`spawnSpot(match, side, kind)` (match.js) uses the side's HQ site and `BAY_V`. Give it the building: `spawnSpot(match, side, kind, site, lane)`; for the workshop, the lane is its build door's `v` (0). `makeRoom` the same.

### Repair door

`src/sim/repair.js`: `repairDoor(match, side)` returns the HQ door. Change to `repairDoorFor(match, t)`: for `KINDS[t.kind].buyAt === 'workshop'` the side's finished live workshop's repair door, else the HQ's. The queue (`slot`, `queueIndex`) and `build[side].repairId` move onto the building's record. `orderRepair` refuses `'invalid'` for a Bison with no workshop (default) and the options bar shows "Needs Workshop".

### The HQ hand-over

At the start nothing changes: the match starts with no units (`duelStart` 0). If `duelStart.heavy` is ever set above 0, those heavies still start at the HQ (they are placed by `createMatch`, not built): document it in the code.

### Determinism

Buildings are stepped in id order after the HQ records. No rng.

## Protocol

- `build` today: the receiver's own `{queue, left, ready}`. Add `buildWs: {queue, left, ready} | null` for the receiver's own workshop (null without one). The enemy's is not sent, as today.
- Tank tuple `exit`: today `[t, clear, door, hid]`. Add the building: `[t, clear, door, hid, building]` with `building` 0 for the HQ or the structure id. The page derives the right door to roll.
- `refused` for a buy: new reason `'locked'`.
- Structures (story 09 tuple) carry the workshop with its `level` and `upgrade` (0..1): the view builds the annex from them. Client: `{type: 'upgrade'}` (no fields: a side has one Workshop), rate-limited and queued like other orders; refusals `'invalid'`, `'max'`, `'money'` answer as `refused` with `place: 'workshop'`.
- Event `'upgraded'` `{id, side, level}` (moments line for the owner).

## Rendering

- **Model:** `tools/blender/kit/buildings.py` (new script, props.py conventions, near + `_far`, `_part` side paint, nodes `base`, `door_build`, `door_repair` pivots so the view can roll them as base_view does). A low, wide hangar about 14 x 12 x 5 m: a curved or sawtooth roof, a big front roller door in the side paint, a smaller side roller door with a red-white stripe (the repair door), a gantry crane rail sticking out over the front apron, oil drums and a tool rack. Toy-like, matching `base_hq.py`. **Level 1 is the hangar on a 14 x 8 m footprint plus an empty fenced yard strip (14 x 4 m) with a painted pad.** **Level 2 is in the same GLB as a node `lvl2`, shown only at level 2:** an annex bay in the yard strip (a second, lower sawtooth roof with its own small roller door, 14 x 4 x 4 m), a rack of three upward-pointing rocket tubes on a rail on the roof, a taller crane mast with a red lamp, and a roof pennant (part `0`, side paint). Another node `crane_arm` (yaw pivot) is the crane that swings over the annex while it is being upgraded. Budget about 5,200 triangles near (4,000 for level 1, 1,200 for `lvl2`), 1,000 far (the far model has the annex as an optional lump node `lvl2`). The view hides `lvl2` at level 1. A picture for the build card: `assets/ui/build_workshop.png` (160 px).
- **Doors:** rolled by `structure_view.js` from `doorWanted`, as `base_view.js` does for the HQ.
- **Upgrade in view:** while `0 < upgrade < 1` the view shows a code-made scaffold round the yard strip and a clip plane that rises on `lvl2` only (story 09's construction look, limited to that node), dust at its base, `crane_arm` swinging at 0.5 rad/s, and a thin progress bar under the Workshop's health bar. At `upgrade` 0 and `level` 2 the scaffold is gone and `lvl2` shows whole. Redraw the cached sun map once at `upgraded` (as at `finished`).
- **Construction / ruin / smoke:** story 09.

## Audio

- Door: the HQ's doors are silent today; keep the Workshop's silent too.
- Ready: `cue_button` with the moments line.
- No new sounds.

## Bot behaviour

`src/sim/bot.js`:

- **When:** after its first salvage tank and first buggy, once its money reaches `structure.workshop.cost + 50` and no enemy has been seen within 60 m of its HQ in the last 20 s. Default about minute 2.
- **Upgrade:** from minute 4 on, when its Workshop is finished and it is allowed artillery (`ARTY_MAX`, story 01) and money is at least `upgradeCost + RESERVE` and no enemy was seen within 60 m of its HQ in the last 20 s: it sends `{type: 'upgrade'}` (one try per 30 s). It buys the Scorpion only at level 2.
- **Where:** `pickSite(match, side, 'workshop', 'behind')` (story 09): within the radius, on the far side of the HQ from the enemy, door facing the island centre.
- **After:** the buying mix becomes "about MIX lights per heavy" again (as today) only once the workshop is finished; before it, it buys lights and buggies.
- **Defence:** when its workshop is hit, the existing defence rule (`DEFEND_FOR`) treats it like the HQ: every combat tank attacks the nearest enemy near it.
- **Rebuild:** if destroyed, it places a new one when it can afford it and no enemy is near.
- **Countering the enemy's:** a strike may target the enemy workshop instead of the HQ when it is seen and closer to the strike group's path (`STRIKE_WORKSHOP_SHARE`, default: target it 30 % of strikes when known). Keep the HQ as the main goal.
- **Repair:** the bot's existing repair rule (story 07: only when it can pay) now sends heavies to the workshop door (through `repairDoorFor`, no bot code change beyond the refusal when it has none). It never repairs buildings (none can be).

## Fog / vision

The workshop is a vision source (`vision.workshop` 40) once finished, at both levels. The enemy learns of it, and of its level, only once seen (story 09 default).

## Salvage

A workshop is not salvage. Salvage tanks still deliver at the HQ's salvage door.

## Repair

Bison and HIMARS: at the workshop's repair door (manual [Repair], costs money per hp: story 07). The workshop itself cannot be repaired (owner).

## Damage visuals

Story 09: smoke from the roof, ruin with rubble, soot 8 m. A level-2 ruin keeps the annex as rubble.

## Game log / dashboard

`built.workshop`, `structuresLost` (story 09), plus new per side fields `workshopAt` (match seconds when its first workshop finished, null if never) and `workshopL2At` (when it first reached level 2, null if never). The dashboard shows the median of both for humans and the bot: the main balance numbers for this story.

## Tests

- `tests/build_queue.test.js`: a Bison buy without a workshop is refused `'locked'` (nothing changes); with a finished workshop it is queued at the workshop and drives out of its door; a light bought at the same time builds in parallel at the HQ; the unit cap counts both queues.
- Workshop destroyed: queued (not started) and ready units refunded, the one in progress lost, the buttons lock, the level is gone (a new Workshop is level 1).
- Upgrade: `orderUpgrade` refuses `'invalid'` (none or unfinished), `'max'` (level 2 or running), `'money'`; it takes `upgradeCost` at once and `upgradeTime` s; the Bison queue keeps building meanwhile; the HIMARS buy is `'locked'` until `level` is 2 and works after; hp rises by `upgradeHp`; a destroyed Workshop mid-upgrade refunds nothing; two seeded runs agree.
- `tests/repair.test.js`: a damaged Bison goes to the workshop's repair door; a light to the HQ's; a Bison with no workshop is refused; the Workshop has no repair order.
- Doors: `doorWanted` per building; the view rolls the workshop's door, not the HQ's.
- `tests/buy_panel.test.js`: locked state and "Needs Workshop" text; "Needs Workshop upgrade" for the HIMARS with a level-1 Workshop; the building badge.
- `tests/options_bar.test.js`: [Upgrade · 200] on a level-1 Workshop only; none at level 2; no [Repair] for any structure.
- `tests/structure_view.test.js` (or the nearest view test): `lvl2` hidden at level 1, scaffold while upgrading, shown at level 2.
- `tests/bot.test.js`: the bot places a workshop in the first 3 minutes of a seeded match on island_03, behind its HQ, and buys a Bison after it; it upgrades from minute 4 when it can pay and then may buy a Scorpion.
- `tests/kinds.test.js`: `needLevel` is 1 or 2 for every kind.
- Protocol: `buildWs`, `exit[4]`, `refused` `'locked'`, structure `level` and `upgrade`, client `upgrade`, event `upgraded`.
- `node tools/balance.mjs --bots` still finishes its duels; record the new median match length.

## Acceptance criteria

- [ ] The Bison button is locked with "Needs Workshop" until a Workshop is finished; the HIMARS button until the Workshop is upgraded ("Needs Workshop upgrade").
- [ ] [Upgrade · 200] on the Workshop: 20 s, the Workshop keeps building Bisons, and the building visibly changes (annex, rocket rack, crane, pennant) with scaffolding while it grows.
- [ ] The Workshop is placed with the story-09 flow, max one, rises in 30 s.
- [ ] Bisons come out of the Workshop's door; Jackals come out of the HQ at the same time.
- [ ] Bisons repair at the Workshop's repair door.
- [ ] Destroying the Workshop locks Bisons and HIMARS again, loses the level and refunds the queue as described.
- [ ] A damaged Workshop cannot be repaired.
- [ ] The bot builds one, upgrades it and uses it.
- [ ] README: Money and buying, The build queue, Repair, and a Workshop paragraph.

## Dependencies

08, 09.

## Out of scope

- A level 3, more than one workshop, upgrades for turrets.
- Cancelling an upgrade for a refund.
- A second buy panel on the workshop.

## Decisions (owner, 7 December 2026)

1. **Upgrade:** "ik wil die fabrieks upgrade wel, ik wil die upgrade trouwens wel visueel kunnen zien aan het gebouw." Kept: level 2 unlocks the HIMARS, 200 money, 20 s, visible on the model (above).
2. **Bison at the start:** no Bison until the Workshop stands (default accepted).
3. **Which units need it:** only the Bison (level 1) and the HIMARS (level 2). "akkoord".
4. **Repair without a Workshop:** a Bison or HIMARS cannot be repaired when the Workshop is gone (default accepted). Repair costs money per hp (story 07); the Workshop itself cannot be repaired.
5. **Refund on loss:** queued units not yet started are refunded; the unit in progress, the Workshop and its upgrade are lost (default accepted).
6. **Distance:** within 100 m of the HQ (story 09).
