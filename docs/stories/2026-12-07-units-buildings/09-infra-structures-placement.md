# 09 Infra: placeable structures and the placement flow

**Size:** L. **Model:** Opus (runtime changes to the navigation grid, line of sight, ids and targeting; one mistake splits the island or breaks determinism).
**Depends on:** 07. Not on 08 (structures have their own table), but build it after 08 so the two refactors do not clash.
**Needed by:** 06 Workshop, 05 Turrets.

**Owner's decisions (7 December 2026) that shape this story:** buildings may stand within **100 m** of the base ("100 m"); turrets may be placed freely within 100 m of any own building (HQ or Workshop); and "Gebouwen repareren kan niet": **buildings cannot be repaired**, so this story has no building repair at all.

## Goal

Owner (7 December 2026), about the workshop: "Dit kan in de buurt van de basis. zelf kiezen, zelf plaatsen." And: "turrets plaatsen. rocket turret of een gun turret."

Both need the same thing: a building the player buys, places on the island near his base, that rises over a build time, has hit points, blocks driving and sight, can be attacked and destroyed, and leaves a ruin. This story builds that system with **no concrete building** except a test kind. Stories 06 and 05 add the workshop and the turrets on top.

It follows the owner's earlier placement decision (docs/superpowers/specs/2026-12-06-salvage-economy-design.md, "Placing on a phone"): tap "Bouw", the grid shows, tap a green hex, a ghost shows there, ✓ to build or ✗ to cancel.

## Player-facing behaviour

1. **[Build] button.** A new button at the bottom right, left of the buy buttons (style.css `#buy`), with a small crane/hammer icon, label "Build". It shows during a match you play (not for onlookers).
2. **The build sheet.** A tap opens a small row above the buy panel with one card per structure kind: picture, name, price, and a state (affordable / dimmed when short of money / greyed with a reason: "Max 1", "Max 4", "Needs Workshop"). A tap outside closes it.
3. **Placing.** Tap a card. The camera stays where it is. The hex overlay (`src/world/hexgrid.js`, drawn by `src/render/grid_overlay.js`, today a debug aid) shows over the allowed area round the own base: **green** hexes where the building fits, **red** where it does not, nothing outside the radius. A line above the buttons says "Tap a green hex to place the Workshop" (style as `hints_view`). The match keeps running.
4. **Ghost.** A tap on a green hex shows the building there as a ghost: the real model, see-through (opacity 0.5), tinted in the side colour, snapped to the hex centre, facing the island centre (owner's earlier call: no rotate button). Its footprint outline shows on the ground in green. Two round buttons float beside it: [✓] and [✗]. A tap on another green hex moves the ghost. A tap on a red hex gives the refused cue and keeps the ghost.
5. **Confirm.** [✓] sends the order. The money is taken at once. The scaffolding appears: the building starts at ground level and rises over its build time (see Rendering), with a thin progress bar over it. [✗] or the [Build] button again leaves placement mode with no cost.
6. **Refused.** If the server refuses (money, spot taken meanwhile, cap), the ghost turns red for 0.6 s, the refused cue plays, and placement mode stays open.
7. **During construction** the structure can be attacked. Its hp grows with its progress. It does nothing until it is done.
8. **Selecting a structure.** A tap on your own finished structure selects it (a ring round the footprint) and shows its health line. The options bar shows only what the kind adds (workshop: [Upgrade], story 06; turrets: nothing). There is no [Repair] for buildings. Tapping an enemy structure with gun units selected is an attack order, as for the enemy HQ today.
9. **Destroyed.** It explodes (the big blast, as the HQ's), becomes a dark ruin (the model darkened and slumped) with a soot mark. The ruin keeps blocking driving and sight (the owner wants every trace to stay). An own structure lost plays the `tank lost` cue and shows an edge marker (`src/ui/awareness.js`, kind 'lost').
10. **Under attack.** An own structure that takes damage shows an edge marker like the base (`'base hit'` kind) and, at most every 10 s, the line "Your <name> is under attack".

## The structure table

New `src/sim/structures.js` (pure):

```js
// size: footprint in metres (length along its heading, width across), height for sight
export const STRUCTURES = {
  // filled by stories 06 and 05; the test kind lives in tests only
};
```

Each entry: `{ length, width, height, cap, near: ['hq'] | ['hq', 'workshop'], vision: true|false, gun: null | rule key }`. Numbers that players may want to tune go in `RULES.structure[kind]` (below), the shapes stay in the table.

## RULES (shared)

| Path | Default | Limit | Admin group | Explanation |
|---|---|---|---|---|
| `build.radius` | 100 | more than 0 | Buildings | Metres from the edge of your HQ (or Workshop, where a kind allows it) within which you may place a building. Owner: 100. Higher: buildings can stand farther out. |
| `build.minGap` | 4 | 0 or more | Buildings | Metres a new building must keep from other buildings, HQs and the island's blocked ground. Higher: a looser base, more room to drive between buildings. |
| `build.startShare` | 0.1 | 0 to 1 | Buildings | Share of its full health a building has when it is placed; it grows to full as it is built. Higher: a fresh scaffold is harder to knock down. |
| `soot.structure` | 8 | 0 or more | Wear | Radius of the scorch a destroyed building leaves, metres. Looks only. |

Per kind, stories 06 and 05 add `structure.<kind>.{hp, cost, buildTime}`, `vision.<kind>` and limits. `cost` and `buildTime` stay in the per-kind block, not in `RULES.cost` (that is units), so the buy panel and the build sheet do not mix.

## Sim changes

### State

`match.structures = []`, each:

```js
{ id, side, kind, x, z, heading, length, width, height,
  hp, built,          // built: 0..1 progress; 1 = done
  level: 1, upgrade: 0, // level 1 or 2 and the upgrade progress 0..1 (only the Workshop upgrades: story 06)
  ruin: false }       // destroyed: stays as a ruin, hp 0; never repaired
```

### Ids

Structure ids start at `STRUCTURE_ID = 200000` (like `SCRAP_ID = 100000` in match.js), counted by `match.nextStructure`. They are positive, so `isHqId(id)` (id < 0) stays the HQ test. Two places break with ids that large and must change:

- `combat.js` `sightKey(t, o)`: `t.id * 65536 + o.id` collides once `o.id >= 65536`. Replace it with a key that holds any id: `t.id * 2 ** 21 + (o.id + 2 ** 20)` (ids stay below 2^20 for tanks and shells in a 15-minute match: check by asserting `match.nextId < 2 ** 20` in the test; mines (story 03) and structures get ranges far apart). Also fix the forget-on-death loop in `stepCombat` that decodes the key.
- Anything that decodes an id by range (`SCRAP_ID` checks) must also know `STRUCTURE_ID`. Grep `SCRAP_ID`.

### Placing: `orderPlace(match, side, kind, x, z)`

Returns `{ok: true, id}` or `{ok: false, reason}`; nothing changes on a refusal. Checks in this order:

1. `'ended'` when the match has a result.
2. `'kind'` for an unknown kind, or a kind whose unlock is missing (`'locked'`: story 05 may require a workshop).
3. `'cap'` when the side already has `cap` live (not ruined) structures of that kind.
4. `'money'` when it cannot pay `RULES.structure[kind].cost`.
5. `'spot'` when `canPlace(match, side, kind, x, z)` fails (below).

On success: pay, snap `(x, z)` to the hex centre (`hexgrid.js` `worldToHex`/`hexCenter`), heading towards the island centre (`islandCentre` in match.js), push the structure with `hp = startShare * hp`, `built = 0`, block it on the grid (below), add the event `{type: 'placed', id, side, kind, x, z, heading}`, and count it in `match.stats[side].builtBy[kind]`.

### `canPlace(match, side, kind, x, z)` (pure, shared with the page)

The page uses the same function to colour the hexes, so it must be cheap: about 160 hexes (100 m radius), each a few dozen cell look-ups. Rules, at the snapped point and heading:

- Within `build.radius` (100 m) of the footprint of an own, finished, non-ruined building listed in the kind's `near` (`baseDistance` for the HQ, the footprint gap for the Workshop). The Workshop is `near: ['hq']`; turrets are `near: ['hq', 'workshop']` and may stand anywhere in that area (free choice, no slots). Turrets do not extend the area.
- Every navigation cell under the footprint plus `build.minGap` is drivable now (`speedAt > 0`; no sea, steep, rock, prop, wreck or other structure) and in the same region as the own HQ's front.
- At most 1 m of height difference under the footprint (as `tools/base_sites.mjs`; use `baseGroundRange` from level.js).
- No live unit (any side) and no wreck within the footprint plus their body radius; no mine (story 03) under it.
- **The island stays connected:** after blocking the footprint, the own HQ's spawn spot and the enemy HQ's spawn spot are still in one region, and no live unit is left in a region of its own. Do this by blocking into a scratch copy of the speed array and running the region labelling on the copy (`relabelRegions` works in place: give it a variant that takes the arrays, or copy `nav` shallowly with new `speed`/`region` arrays). This is the expensive part: run it only for the hex that was tapped (on the page) and on the server's check, not for every hex while colouring. While colouring, skip it and show such a hex green; a ✓ that the full check refuses gets `'spot'`.

### Grid blocking (trap)

- Block every cell within `TANK_RADIUS` of the footprint (as `blockBases` in `src/world/navgrid.js` does for the HQ sites; call it with a one-site list), then `relabelRegions(nav)`.
- **Also update `nav.baseSpeed`.** `salvage.js` `reblockWrecks` rebuilds the grid from `nav.baseSpeed` (the grid without wrecks). If a structure is not in `baseSpeed`, the next wreck pick-up opens the structure's cells again. Write the block into both arrays.
- Units standing in newly blocked cells cannot happen (placement refuses them), but a unit driving in while the order lands can: run `leaveBlocked` for every live tank after placing, as `stepCombat` does after a wreck.
- Routes through the new building: tanks plan again when their path is no longer clear (drive.js already handles a changed grid).
- A ruin stays blocked. Nothing is ever unblocked.

### Line of sight (trap)

`sight.js` keeps a static per-level blocker grid (`sightBlockers(level)`, cached in a WeakMap), so runtime buildings are not in it. Do not rebuild that cache (the level is shared by matches on the server). Instead, pass the match's structures as extra blockers the way wrecks are passed today: `lineClear(level, a, b, wrecks, boxes)`, `canSee(level, shooter, target, wrecks, boxes)`, `canSeeBase(...)`, with `boxes` = `match.structures` as `{x, z, hw, hd, rot, top}` shapes (the shape format `blockerShapes` already uses). Update every caller: `combat.js` `canLook`, `hq_defence.js`, `bot.js` (uses `canSee`), and the hint "you can only hit what you can see".

Vision (fog, t47 on feat/polish) is terrain only and stays so (its documented shortcut): buildings do not hide units from the fog.

### Targeting and damage

- **No fog leak through orders:** `orderAttack` refuses `'invalid'` for a structure id unless that structure's `seen[side]` is true (below). Today `server/lobby.js` `carryOut` only fog-checks ids found in `match.tanks`; structure ids are sequential from 200000 and easy to guess, and the attacker's route in `routes` would show where an unseen building stands. Put the check in `orderAttack` itself, so the bot and the sandbox get it too.
- A structure is a target for an explicit attack order, and (t61) a gun unit auto-aims at it, as at the HQ, when no enemy unit is a valid auto target (units first); it must be seen by the side (`seen[side]`), in range and in sight, and one under construction counts like the finished one. An order always wins.
- Generalise the HQ path: `hq.js` `targetOf(match, id)` returns a live structure for an id ≥ `STRUCTURE_ID`. `combat.js` `orderAttack` accepts it (enemy side only). `combat.js` `stepCombat` treats a structure target like the HQ (in range by footprint gap, line of sight to the nearest footprint point with `baseAimPoint`). `fireShell` hits a structure without an rng draw, as for the HQ (`atHq` becomes "is a building"). `land()` calls `damageStructure(match, s, dmg, by)`.
- `damageStructure`: subtract, set `hitAt`, event `{type: 'hit', id, ...}` as for the HQ. At hp ≤ 0: `ruin = true`, `hp = 0`, event `{type: 'destroyed', id, side, kind: <structure kind>, x, z, heading, by}`, `addSoot(match, x, z, RULES.soot.structure)`. A structure under construction can be destroyed too (its money is lost).
- Stats: `destroyed`/`lost` count units only. Add `structuresLost` and `structuresDestroyed` per side.

### Construction

In `stepMatch`, after `stepBuild`: each structure with `built < 1` gains `SIM_DT / buildTime` and hp grows by the same share of its max hp (so damage taken during construction stays taken). At `built >= 1`: `built = 1`, event `{type: 'finished', id, side, kind}`.

### No repair

Owner: "Gebouwen repareren kan niet." A damaged building stays damaged for the rest of the match: there is no repair order, no `repairStructure` message and no bot rule. (Units are repaired for money at a door: story 07.) The only way to get a fresh building is to lose it and place a new one.

### Vision sources

`src/sim/vision.js` `eachSource` and `visibleTo` (feat/polish version, the closure-free loop): add the side's finished, non-ruined structures with `RULES.vision[kind]` and the base eye `EYE_BASE`. Kinds with `vision: false` add nothing.

### Determinism

No rng in any of this. Structures are processed in `match.structures` order (by id). `canPlace` is pure and gives the same answer on the page and the server for the same match state.

### Win rule

Unchanged: only the HQ decides the match (`result.js`).

## Protocol

- Client: `{type: 'place', kind, x, z}` (finite numbers, a known structure kind). Same rate limit and queue as the other orders (`server/lobby.js` `carryOut` and the accepted-types list). A refusal is answered `{type: 'refused', reason, place: kind, x, z}` so the page can show it at the spot.
- Server, full and snap: `structures: [[id, side, kind, x, z, heading, hp, built, ruin, level, upgrade], ...]`, positions to the centimetre, `hp` to 1/100, `built` and `upgrade` to 1/1000. Story 05 appends `turret`.
- **Fog (default):** an enemy structure is sent to a player only once his side has seen it: the sim keeps `seen: [bool, bool]` per structure, set in the step when any point of its footprint is `visibleTo` that side (check its centre and four corners, every 0.5 s, not every step). Once seen it is always sent, with live hp (a building does not move; the owner can see the damage he did). The HQs stay always visible, as today. A spectator gets all.
- Events: `placed` and `finished` follow the same rule (sent to the enemy only when the structure is seen); `destroyed` of a structure always passes (it leaves a ruin, static, like a wreck).
- `src/net/online_view.js`, `interp.js`: decode into `{id, side, kind, x, z, heading, hp, built, ruin, level, upgrade}`; no interpolation needed (static), but `built` and `hp` ease.

## Rendering

- **New view** `src/render/structure_view.js`, modelled on `base_view.js` (shares the tank material with side paint, `_part` conventions, LOD at 300 m, casts into the cached sun map once finished; while it is being built it is a mover, so the cached map is not redrawn every frame. Redraw the cached map once at `finished` and once at `destroyed`).
- **Construction look:** a clip plane rises from the ground to the roof with `built`, and a simple scaffold (thin poles, generated in code, no model) stands round the footprint until done. A little dust at the base while building.
- **Ghost:** the same model with a transparent unlit material in the side colour, plus the footprint outline (the draped ground-mark mesh of `tank_view.js` can draw a rectangle; or a new thin draped line loop).
- **Hex overlay:** `grid_overlay.js` today is a debug toggle with a shader define. Add a "placement" mode: the same honeycomb, limited to a circle round a point, coloured from a small per-hex texture the page fills with `canPlace` results (green, red, none). It must cost nothing when off (keep the define approach).
- **Ruin:** the model darkened (multiply 0.25), sunk 0.3 m and tilted 3 degrees, plus a few rubble props (`rubble_a`/`rubble_b` already exist in assets/models).
- **Damage smoke:** as tanks (`RULES.damageSmoke` shares), from 2 or 3 points on the roof.
- **Health bars:** `src/ui/health_bars.js` draws one over a damaged or selected structure, and the construction progress as a thin grey bar under it.
- **Models:** none here. Stories 06 and 05 add `tools/blender/kit/buildings.py` models.

## Audio

- Confirm placement: `cue_move` (an order). Refused: `cue_refused`.
- Construction: no loop (keeps the voice budget free). One `cue_button`-like soft clank at `finished` for the owner only (interface bus). New sound is optional; default reuse `cue_button`.
- Destroyed: `destroyed`, louder (gain 1.4) for a building.
- Hits: `hit_armour`.

## Bot behaviour

Shared helper in `src/sim/bot.js` (or a new `src/sim/bot_build.js` to keep bot.js readable): `pickSite(match, side, kind, prefer)` walks the hex centres within the radius, keeps those where `canPlace` is true (with the connectivity check, at most 10 candidates checked fully per think), and scores them by `prefer`: `'behind'` (away from the enemy HQ: the workshop) or `'front'` (towards the enemy, on high ground: turrets). It returns `{type: 'place', kind, x, z}`. Stories 06 and 05 decide when it builds what. The bot never repairs a building (none can be).

## Fog / vision

See Protocol. Buildings give vision when their kind says so (turrets yes, workshop yes with a small radius, see 06).

## Salvage

Ruins are not wrecks: not towable, no value (default). They stay forever.

## Repair

None for buildings (owner's decision).

## Damage visuals

Smoke, then ruin and soot (above).

## Game log / dashboard

Per side: `built` (count per structure kind) and `structuresLost`. `server/game_log.js` copies them from `match.stats`. The dashboard adds a "Buildings" row (built and lost per kind), tolerant of older records without it.

## Tests

New `tests/structures.test.js` with a test kind (`{length: 8, width: 8, height: 4, cap: 2, near: ['hq']}` and test RULES):

- `orderPlace` refusal order: ended, kind, cap, money, spot; nothing changes on a refusal (money, grid, list).
- Placement snaps to the hex centre and faces the island centre.
- `canPlace` refuses: outside the radius, on steep or wet ground, over a tank or wreck, overlapping another building, and a spot that would cut the only route between the bases (build a narrow test level or use island_03's bridge).
- The grid: cells under the footprint are blocked in `nav.speed` **and** `nav.baseSpeed`; picking up a wreck afterwards (`reblockWrecks`) keeps them blocked.
- A tank routed through the spot before placing plans around it after.
- Line of sight: a structure between two tanks blocks their shots; removing nothing restores it (ruins keep blocking).
- Attack: an attack order on an enemy structure works, shells always hit, hp falls, `destroyed` at 0, ruin and soot, `structuresLost` counted.
- Construction: hp grows from `startShare`; damage during construction stays; `finished` at `buildTime`.
- No repair: there is no order, message or button; `{type: 'repairStructure'}` parses to null.
- `sightKey`: no collision for ids up to 2^20 and structure ids.
- Fog: an unseen enemy structure is not in the player's full state or snaps; after one sighting it always is.
- Determinism: the same seed and orders, including places, give the same match on two runs.
- Protocol: `place` parses; bad numbers and unknown kinds are null; the tuple carries `level` and `upgrade`.
- Radius: a spot 99 m from the HQ footprint is allowed, 101 m refused; a turret kind may use a Workshop 90 m out as its anchor.

## Acceptance criteria

- [ ] [Build] opens the build sheet; a card enters placement mode; green and red hexes show round the base; a tap shows a ghost; ✓ places, ✗ cancels.
- [ ] Placed buildings rise over their build time, block driving and shots, can be attacked and destroyed, and leave a ruin that keeps blocking.
- [ ] No placement can ever cut the island in two or trap a unit.
- [ ] Picking up wrecks never reopens a building's cells.
- [ ] Buildings cannot be repaired (no button, no message); they stay damaged.
- [ ] The enemy only learns of a building once he has seen it.
- [ ] Same match for the same seed and orders; `npm test` green.
- [ ] README section "Buildings" describes the flow, the rules and the files.

## Dependencies

07 (and after 08 to avoid conflicts).

## Out of scope

- Concrete buildings (06, 05).
- Selling, cancelling with a refund, moving or rotating a building.
- Repairing buildings (the owner said it cannot be done).
- Builder units (buildings rise by themselves).
- Walls, power, or a tech tree.

## Decisions (owner, 7 December 2026)

1. **Radius:** "100 m (buildings within 100 m of the HQ)". `build.radius` 100.
2. **Fog:** enemy buildings are hidden until seen once (default accepted: "neem verder alle standaarden over").
3. **Ruins:** block driving and sight forever, not towable (default accepted).
4. **Repair:** "Gebouwen repareren kan niet." No building repair, so no repair cost either.
5. **Cancel:** no refund for a building under construction (default accepted).
