# 06 Workshop: the extra tank building

**Size:** L. **Model:** Opus (generalises the build queue, doors, spawn spot and repair from "the HQ of a side" to "a building", and teaches the bot to place it).
**Depends on:** 08 (kinds with `buyAt`), 09 (structures and placement). **Needed by:** 01 HIMARS (built here).

## Goal

Owner (7 December 2026): "extra tankbuilding bijgebouw kopen. Voor de grote tank moet je een nieuwe gebouw kopen en plaatsen. Dit kan in de buurt van de basis. zelf kiezen, zelf plaatsen. Alleen als je dit gebouw hebt kun je meer geavanceerde eenheden maken zoals de grote tank, of de HIMARS. Deze eenheden komen uit dit gebouw, en repareren hier ook."

The earlier spec (2026-12-06-salvage-economy-design.md) already had "a tank factory the player places himself, one per side, level 1 unlocks the heavy, an upgrade to level 2 unlocks the rocket tank". The owner's new words replace that: **one building, no upgrade, it unlocks both the Bison and the HIMARS** (default; the upgrade is listed as an open question).

## Player-facing behaviour

- **Buying it:** [Build] → the Workshop card (picture, "Workshop", 300) → placement (story 09) within `build.radius` of the HQ. Max 1 per side. It rises over 30 s.
- **Locked buttons:** until the side has a finished Workshop, the Bison button (and the HIMARS button after story 01) shows a small lock and the line "Needs Workshop" under the price, greyed (`data-state 'locked'` in `src/ui/buy_panel.js`). A tap gives the refused cue and briefly flashes the [Build] button (a pointer to how to unlock). This replaces the earlier spec's "locked buttons show a lock and the building they need" (same idea).
- **Where they come from:** a Bison or HIMARS bought at the bottom-right buy panel is queued **at the Workshop** and drives out of the Workshop's big door. Light, buggy, salvage and marines keep coming from the HQ. The two buildings build **in parallel**: each has its own queue (one unit at a time each). The buy buttons show the count queued and the build bar per kind, as today; a small building badge on each button (HQ or Workshop icon) says where it comes from.
- **Selecting the Workshop** (tap it): ring round the footprint, options bar shows [Repair] when damaged (story 09) and a line "Building: Bison 60 %" / "Queue: 2". The buy panel stays the one place to buy (no second set of buy buttons; simpler on a phone).
- **Repair:** a damaged Bison or HIMARS gets [Repair] as today. It drives to the **Workshop's** repair door, not the HQ's. Other kinds keep using the HQ's door. With no Workshop (destroyed), [Repair] on a Bison is refused with the line "Needs Workshop" (default; see open questions).
- **Losing it:** the Workshop can be attacked like any building. When it is destroyed: its queue is cleared and the money of units **not yet started** comes back; the unit in progress is lost. Bison/HIMARS buttons lock again. Units already out stay. A new Workshop can be placed (no extra price penalty).
- **Feedback:** "Workshop ready" line under the clock when it finishes (moments line, `src/ui/moments.js` `TEXTS`), with `cue_button`. "Your Workshop is under attack" from story 09.

## RULES (proposed)

| Path | Default | Limit | Admin group | Explanation |
|---|---|---|---|---|
| `structure.workshop.hp` | 900 | more than 0 | Workshop | Health of the Workshop. The HQ has 1500. Higher: harder to raid. |
| `structure.workshop.cost` | 300 | more than 0 | Workshop | Price to place it. With 200 to start and 2 a second, the first Workshop comes after about 50 s of saving (sooner with salvage). |
| `structure.workshop.buildTime` | 30 | at least 0.5 | Workshop | Seconds it takes to rise after placing. |
| `vision.workshop` | 40 | 0 or more | Vision | Metres it sees round itself once built. |
| `buildQueueMax` | 5 | whole number, at least 1 | Build queue | Unchanged, now **per building**. |

Footprint (table, not RULES): `length 14, width 12, height 5`, `cap 1`, `near: ['hq']`. The doors are in `doors.js` (below).

`RULES.cost.heavy` (250) and `RULES.buildTime.heavy` (15) stay. The Bison is no longer buyable at the HQ: that is a balance change at the start of the match (no Bison before about minute 2). See open questions.

## Sim changes

### Where a kind is built

`KINDS[kind].buyAt` (story 08): set `heavy: 'workshop'`. Story 01 adds `artillery: 'workshop'`.

### Build queues per building

Today `match.build[side] = {queue, left, ready, exitId, dockId, repairId, repairSeq, roomId}` (src/sim/build.js `createBuild`), tied to the HQ site of the side. Change to one record per **building**:

- Keep `match.build[side]` as the HQ's record (so old code and the protocol stay simple).
- Add `structure.build = {queue, left, ready, exitId, repairId, repairSeq, roomId}` on a workshop structure (no `dockId`: salvage still delivers at the HQ).
- `orderBuy(match, side, kind)` (match.js): choose the record by `KINDS[kind].buyAt`. If it is `'workshop'` and the side has no finished, live workshop: refuse `'locked'` (new reason, checked after `'kind'`, before `'cap'`). `RULES.unitCap` counts live units plus queued and ready units **of both buildings** (`pendingCount` sums both). `'queue'` checks the chosen building's queue only.
- `stepBuild(match, spawnSpot, makeRoom)`: loop over the HQ records and every live workshop's record with the same code. Factor the per-record body into `stepBuildRecord(match, side, rec, site, spawnSpot, makeRoom)`; `site` is the HQ base site or the workshop structure (both have `x, z, heading, length, width`).
- On workshop destroyed (`damageStructure` in story 09 calls a hook): refund `RULES.cost[k]` for every kind in `queue` except `queue[0]`, plus every kind in `ready` (finished but not out yet: refunded too, default), and clear the record. A unit mid-exit (`exitId`) keeps driving out (its tank exists).

### Doors

`src/sim/doors.js` has one `DOORS` list in the HQ's local frame. Make it a table per building type: `DOORS = { hq: [...as today...], workshop: [ {name: 'build', ...}, {name: 'repair', ...} ] }`, and `doorPlane(site, i, type = 'hq')`. `DOOR_COUNT` and `doorWanted(tanks, out)` index flags by `side * DOOR_COUNT + door`: change the key to `(buildingIndex, door)`. Simplest: `tank.exit.building` = the structure id (or null for the HQ), and the view keeps flags per building in a Map (`doorWanted` returns `Map<buildingKey, flags[]>` or fills per-building arrays). Update `src/render/base_view.js` users of `doorWanted`/`newDoorFlags` and the new `structure_view.js`.

Workshop door layout (local frame, u along heading, v across; match the model in `tools/blender/kit/buildings.py`): `build` door in the front wall (u = +7, v = 0, face 0, width 6), `repair` door in the side wall (u = -2, v = -6, face -PI/2, width 5).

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
- Structures (story 09 fields) carry the workshop.

## Rendering

- **Model:** `tools/blender/kit/buildings.py` (new script, props.py conventions, near + `_far`, `_part` side paint, nodes `base`, `door_build`, `door_repair` pivots so the view can roll them as base_view does). A low, wide hangar about 14 x 12 x 5 m: a curved or sawtooth roof, a big front roller door in the side paint, a smaller side roller door with a red-white stripe (the repair door), a gantry crane rail sticking out over the front apron, oil drums and a tool rack. Toy-like, matching `base_hq.py`. Budget about 4,000 triangles near, 800 far. A picture for the build card: `assets/ui/build_workshop.png` (160 px).
- **Doors:** rolled by `structure_view.js` from `doorWanted`, as `base_view.js` does for the HQ.
- **Construction / ruin / smoke:** story 09.

## Audio

- Door: the HQ's doors are silent today; keep the Workshop's silent too.
- Ready: `cue_button` with the moments line.
- No new sounds.

## Bot behaviour

`src/sim/bot.js`:

- **When:** after its first salvage tank and first buggy, once its money reaches `cost.workshop + 50` and no enemy has been seen within 60 m of its HQ in the last 20 s. Default about minute 2.
- **Where:** `pickSite(match, side, 'workshop', 'behind')` (story 09): within the radius, on the far side of the HQ from the enemy, door facing the island centre.
- **After:** the buying mix becomes "about MIX lights per heavy" again (as today) only once the workshop is finished; before it, it buys lights and buggies.
- **Defence:** when its workshop is hit, the existing defence rule (`DEFEND_FOR`) treats it like the HQ: every combat tank attacks the nearest enemy near it.
- **Rebuild:** if destroyed, it places a new one when it can afford it and no enemy is near.
- **Countering the enemy's:** a strike may target the enemy workshop instead of the HQ when it is seen and closer to the strike group's path (`STRIKE_WORKSHOP_SHARE`, default: target it 30 % of strikes when known). Keep the HQ as the main goal.
- **Repair:** the bot's existing repair rule now sends heavies to the workshop door (through `repairDoorFor`, no bot code change beyond the refusal when it has none).

## Fog / vision

The workshop is a vision source (`vision.workshop` 40) once finished. The enemy learns of it only once seen (story 09 default).

## Salvage

A workshop is not salvage. Salvage tanks still deliver at the HQ's salvage door.

## Repair

Bison and HIMARS: at the workshop's repair door (manual [Repair]). The workshop itself: manual [Repair] with money (story 09).

## Damage visuals

Story 09: smoke from the roof, ruin with rubble, soot 8 m.

## Game log / dashboard

`built.workshop`, `structuresLost` (story 09), plus a new per side field `workshopAt` (match seconds when its first workshop finished, null if never). The dashboard shows the median `workshopAt` for humans and the bot: the main balance number for this story.

## Tests

- `tests/build_queue.test.js`: a Bison buy without a workshop is refused `'locked'` (nothing changes); with a finished workshop it is queued at the workshop and drives out of its door; a light bought at the same time builds in parallel at the HQ; the unit cap counts both queues.
- Workshop destroyed: queued (not started) and ready units refunded, the one in progress lost, the buttons lock.
- `tests/repair.test.js`: a damaged Bison goes to the workshop's repair door; a light to the HQ's; a Bison with no workshop is refused.
- Doors: `doorWanted` per building; the view rolls the workshop's door, not the HQ's.
- `tests/buy_panel.test.js`: locked state and "Needs Workshop" text; the building badge.
- `tests/bot.test.js`: the bot places a workshop in the first 3 minutes of a seeded match on island_03, behind its HQ, and buys a Bison after it.
- Protocol: `buildWs`, `exit[4]`, `refused` `'locked'`.
- `node tools/balance.mjs --bots` still finishes its duels; record the new median match length.

## Acceptance criteria

- [ ] The Bison button is locked with "Needs Workshop" until a Workshop is finished.
- [ ] The Workshop is placed with the story-09 flow, max one, rises in 30 s.
- [ ] Bisons come out of the Workshop's door; Jackals come out of the HQ at the same time.
- [ ] Bisons repair at the Workshop's repair door.
- [ ] Destroying the Workshop locks Bisons again and refunds the queue as described.
- [ ] The bot builds one and uses it.
- [ ] README: Money and buying, The build queue, Repair, and a Workshop paragraph.

## Dependencies

08, 09.

## Out of scope

- Upgrading the workshop (level 2).
- More than one workshop.
- A second buy panel on the workshop.

## Open questions

1. **Upgrade:** the earlier spec had a level-2 upgrade for the rocket unit. The new words say one building unlocks both. Default: **no upgrade**. Correct?
2. **Bison at the start:** no Bison until the Workshop stands (about minute 2). OK, or should the HQ keep selling Bisons at a higher price?
3. **Which units need it:** default Bison and HIMARS. Should the marines or the buggy also need it? Default no.
4. **Repair without a Workshop:** default a Bison cannot be repaired when the Workshop is gone. Or fall back to the HQ's door?
5. **Refund on loss:** default refund for queued units not yet started. Or lose everything?
6. **Distance:** "in de buurt van de basis": default 70 m from the HQ footprint (story 09).
