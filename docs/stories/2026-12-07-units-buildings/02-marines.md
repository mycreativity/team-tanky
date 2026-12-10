# 02 Marines: an infantry squad that tanks can run over (name: Moles)

**Size:** L. **Model:** Opus (the first non-vehicle unit: soft bodies, crushing, weapon-versus-target rules, determinism in the drive step).
**Depends on:** 08 (kind table with `class: 'infantry'`), 10 (splash hurts squads). Uses `shot_mg` from 04 (if 04 is not built, add the sound here). **Needed by:** 03 (the squad lays the mines).

## Goal

Owner (7 December 2026): "mijnenlegger. Nee geen boot, ik wil een 3-tal mariniers (mensen) die mijnen kunnen leggen, en light machine gun power. ze kunnen overreden worden door tanks (net als in de RTS Dune 1 en 2)"

A squad of three soldiers with a light machine gun. It is slow and soft, but cheap, small and hard to hit with a cannon. Any enemy vehicle that drives over a soldier kills him.

Owner's decisions (7 December 2026): "Ik wil dat alleen mariniers mijnen kunnen leggen. 2x per unit, daarna moeten ze terug naar HQ voor refill (die kost geld 20 p/mijn). Mariniers kunnen alleen lopen, dus zijn traag en erg kwetsbaar in open veld. Door bossen etc. veel minder kwetsbaar." So: **only the marines lay mines, each squad carries 2, then walks back to the HQ and pays 20K per mine to refill** (story 03); they only walk, so they are slow and very vulnerable in the open, and **much less vulnerable among trees** (the cover rule below). Lost men are never refilled ("Q11: no"). That is the well-known genre rule (tanks crush infantry). We use the mechanic only: no art, names or sounds from any other game.

**This story builds the squad: moving, shooting, being hit, being crushed.** Laying mines is story 03, on top of this one.

## Player-facing behaviour

- **Buying:** a buy-panel button at the HQ, picture `assets/ui/tank_marines.png` (three small figures), price 80K (the two mines they start with are included). Built in 7 s; the three walk out of the HQ's bay door in a short file. No Workshop is needed (owner: "akkoord").
- **Look:** three small soldiers (about 1.8 m tall, so small at game zoom; they get a selection ring and health pips that stay readable). Helmets and packs in the side paint, one carries the light machine gun. They stand in a loose triangle about 1.5 m apart. Walking: a simple two-frame step. Firing: they kneel.
- **Orders:** like every unit: tap one of the three (the tap radius is per squad), double-tap selects every squad on screen, [All] includes them, tap ground to move, tap enemy to attack. The squad moves as one unit.
- **Speed:** they only walk: about 3.2 m/s on grass (a Jackal is 9). They wade through inland water slowly (0.9 m/s) and climb slopes well. Slow and soft in the open: a tank, a Hare or a rocket reaches them long before they reach cover.
- **Mines carried:** two per squad (shown as two small disc pips next to the three man pips); only they can lay mines (story 03). Empty, they walk to the HQ to refill for money.
- **Fighting:** the machine gun fires every 0.6 s (drawn as short tracer bursts). Strong against other squads and the buggy, weak against armour: against vehicles and buildings it does 40 % damage.
- **Being hit:** the squad has 90 hp, 30 per man. Each 30 hp lost drops one man (he falls and fades; the squad keeps walking with two, then one). Health shows as three pips, not a bar. Cannon shells hit them less often (small targets: 60 % of the normal hit chance); machine guns and splash hit them normally. Rockets and mines with splash are very strong against them.
- **Cover (owner: "Door bossen etc. veel minder kwetsbaar"):** a squad **among trees** takes much less damage. "Among trees" is the existing rule `amongTrees` in combat.js (at least 3 blocking pines within 8 m of the squad's centre; the same rule that gives every unit `treeCover`). For infantry it stacks on top of `treeCover`: the hit chance of every shot at the squad is multiplied by `marines.coverShare` (0.5) as well, so a cannon hits 0.6 x 0.6 x 0.5 = 18 % of the normal chance (never below the 10 % floor), and **splash and mine damage to the squad is halved** (`blast` applies the same factor, story 10), because splash has no hit draw. In the open there is no protection at all. Other kinds do not get this extra cover. The nav grid blocks pines for every unit (a tank cannot drive into a dense wood), so a squad deep in a grove can only be reached by fire, not crushed; crushing happens at the edge and in the open. No change to driving rules is needed.
- **Bot and players alike** should use groves as strongpoints: the bot parks its guard squads in cover (Bot behaviour below).
- **Crushed:** an **enemy vehicle** that drives over a soldier (its body covers him while it moves faster than a walk) kills that man at once. A short crunch, a dust puff, the man is gone. Own vehicles never crush own men. Vehicles do not slow down or swerve for enemy infantry; infantry cannot walk through vehicles (they step around).
- **Feedback:** losing a man plays nothing; losing the whole squad plays the `tank lost` cue and shows the lost edge marker as for a tank. A crush of one of your men: the crunch at the spot and a tick haptic for its owner.

## RULES

New kind key `marines`. Compare: Jackal hp 110 range 30 damage 10 reload 1.0 vision 70, cost 100K.

| Path | Default | Limit | Admin group | Explanation |
|---|---|---|---|---|
| `marines.hp` | 90 | more than 0 | Moles | Health of the whole squad: 30 per man with 3 men. |
| `marines.men` | 3 | whole number, at least 1 | Moles | Soldiers in a squad. Each holds hp / men of its health. |
| `marines.speedFactor` | 0.45 | more than 0 | Moles | Times the ground speed (grass 7 m/s): about 3.2 m/s. |
| `marines.range` | 22 | more than 0 | Moles | Machine gun range, metres. |
| `marines.damage` | 6 | 0 or more | Moles | Damage per burst against infantry. |
| `marines.armourShare` | 0.4 | 0 to 1 | Moles | Share of the damage that reaches vehicles and buildings. 0.4: 2.4 per burst on a tank. |
| `marines.reload` | 0.6 | at least 0.1 | Moles | Seconds between bursts. |
| `marines.shellSpeed` | 250 | more than 0 | Moles | Tracer speed. |
| `marines.bodyRadius` | 1.4 | more than 0 | Moles | The squad as a circle for bumping into others. |
| `marines.turretRate` | 4 | more than 0 | Moles | How fast they turn to a new target. |
| `marines.muzzleForward` | 0.5 | 0 or more | Moles | |
| `marines.muzzleHeight` | 1.0 | 0 or more | Moles | Kneeling. |
| `marines.crater` | 0 | 0 or more | Moles | Bullets leave no crater. |
| `marines.uphillK` | 0.6 | 0 or more | Moles | People climb well. |
| `marines.waterFactor` | 1 | more than 0 | Moles | (story 04's rule) no water bonus. |
| `marines.mines` | 2 | whole number, 0 or more | Moles | Mines a squad carries. Only marines lay mines. Refilled at the HQ for `mine.cost` each (story 03). |
| `marines.coverShare` | 0.5 | 0 to 1 | Moles | Share of the normal chance to be hit (and of splash damage) when the squad stands among trees, on top of `treeCover`. 0.5: half. 1: forests give them no extra cover. |
| `marines.cannonHitShare` | 0.6 | 0 to 1 | Moles | Hit chance of a cannon or rocket shot at a squad, as a share of the normal chance. Machine guns and splash ignore it. |
| `marines.crushSpeed` | 0.8 | 0 or more | Moles | m/s an enemy vehicle must at least move to crush a man. 0: even a standing tank crushes. |
| `marines.crushShare` | 0.8 | 0 to 1 | Moles | Share of the vehicle's body radius within which a man under it is crushed. |
| `cost.marines` | 80000 (80K) | more than 0 | Money and buying | Price. |
| `buildTime.marines` | 7 | at least 0.5 | Build queue | Seconds at the HQ. |
| `vision.marines` | 50 | 0 or more | Vision | Metres they see. |

Builder's constants (not RULES): `EYE_INFANTRY = 1.7` m (vision.js; they see over less than a tank's 3 m eye); the triangle `MEN_OFFSETS = [[0.9, 0], [-0.6, 0.9], [-0.6, -0.9]]` metres (forward, left) round the squad centre, turned by its heading.

## Sim changes

### The unit

- `src/sim/kinds.js`: `marines: { class: 'infantry', gun: 'mg', buyAt: 'hq', code: 6, engine: null, shot: 'mg' }`.
- `createTank` (drive.js) for an infantry kind adds `men: (1 << men) - 1` (a bit per living man; 7 for three).
- Living men: `menAlive(t) = popcount(t.men)`. The squad's hp and its men stay in step: after any damage, while `menAlive(t) > ceil(t.hp / manHp)`, clear the **highest** living bit (the man at the back falls first). `manHp = hp / men`.
- The squad's position is its centre; a man's position is `centre + rotate(MEN_OFFSETS[i], heading)`. Picture and crush use the same function `manAt(t, i)` (export it from a new `src/sim/infantry.js`).

### Moving

- Same `stepDrive`, route search and nav grid as tanks (`match.nav` with `TANK_RADIUS` clearance). Shortcut: soldiers do not squeeze through gaps a tank cannot pass; document it in infantry.js (`shortcut: infantry use the tanks' grid, upgrade with a finer infantry grid if levels need foot paths`).
- Track stamps: none for infantry (no `addStamp` call when `isInfantry`), or a faint footprint code; default none.
- Bodies (`match.js` `stepMatch` builds `bodies` for avoidance). New rule:
  - An **infantry** squad avoids every live unit and wreck (as tanks do).
  - A **vehicle** avoids own infantry (no friendly crush, it steers round them) but **not enemy infantry**: leave those out of the vehicle's `others` list. So it drives straight over them.
  - Build the lists once per step: `bodiesFor(side, vehicle)`; keep it allocation-light (two pre-filtered arrays per side).
- Overlaps: a parked or slow enemy vehicle can end up on top of a squad (it ignores them). `stepDrive` already refuses only steps that bring a body **closer** to a circle it overlaps (`drive.js`, the overlap test near line 546), so a squad can always walk out from under a vehicle. Keep that, and add a test: a squad under a parked enemy tank walks out when ordered.
- Yielding (`giveWay`): infantry never ask a vehicle to yield and are asked like any idle unit.

### Crushing

New `stepCrush(match)` in `src/sim/infantry.js`, called in `stepMatch` **after all units drove and before `stepSalvage` and combat**. For each live infantry squad in `match.tanks` order, for each living man `i` in bit order, for each live enemy vehicle in `match.tanks` order with `|speed| >= crushSpeed` and not in a door: if `dist(manAt(squad, i), vehicle) < bodyRadius(vehicle) * crushShare`, the man dies: clear bit `i`, set `hp = min(hp, menAlive * manHp)`, event `{type: 'crushed', id: squad.id, man: i, by: vehicle.id, x, z}` (the man's spot). If no man is left: hp 0 and the squad dies as below with `by` the vehicle. No rng. Fixed order, so the page and the server agree.

The HIMARS (deployed, speed 0) and any standing tank never crush (speed rule). A salvage tank crushes (it is a vehicle).

### Shooting

- `hitChance` (combat.js): when the target is infantry and the shooter's gun is not `'mg'`, multiply by `RULES[target.kind].cannonHitShare`. When the target is infantry **and** `amongTrees(level, x, z)`, multiply by `RULES[target.kind].coverShare` (for every gun, MG included). Both apply before the 10 % floor. The HQ launcher and turrets count as not-mg. No extra rng draw: the cover only changes the one hit draw's threshold.
- `fireShell`: damage = `rule.damage * (rule.armourShare ?? 1)` when the target is not infantry; full against infantry. Put the final number on the shell (as today).
- Splash (story 10): squads take full splash in the open (no share): splash is what kills infantry; among trees `blast` multiplies a squad's damage by `coverShare`.
- Auto-aim: vehicles and turrets aim at squads like any unit (nearest first). The bot and players will want to crush instead; that is a move order (see Bot).
- The squad turns (its `turret` angle is the facing of the gunner) at `turretRate`.

### Dying

- In `stepCombat`'s "destroyed become wrecks" block and in `stepCrush`: an infantry squad leaves **no wreck** and does not block the grid (skip `match.wrecks.push`, `blockCircle`, `relabelRegions` for it). It does leave a small soot mark? Default: no soot; a small permanent "dropped gear" decal (picture only, from the `'destroyed'` event with `kind: 'marines'`).
- `'destroyed'` event as for tanks (with kind), so stats count `lost`/`destroyed` per squad.

### Doors and repair

- The bay exit (build.js) works for them (the squad walks out along the lane at `exitSpeed`; set their exit speed to `min(exitSpeed, their top speed)` so they do not slide at 6 m/s).
- No repair door for infantry: `orderRepair` refuses `'invalid'` for infantry; the options bar does not show [Repair] for them (`OPTION_DEFS` `appliesTo` checks `isVehicle`).
- No salvage of squads.

## Protocol

- Tank tuple: add `men` (bitmask, 0 for vehicles) at the end. Decode it in `decodeTank` and `interp.js`.
- Event `'crushed'` `{id, man, by, x, z}`: `eventVisibleTo` like `'hit'` (by its position); `maskEvent` drops `by` when the crusher is hidden from the receiver.
- `'buy'` kind `'marines'` through the kind table.

## Rendering

- **Model:** new `tools/blender/kit/infantry.py` (props.py conventions), writing `assets/models/marine.glb` (near) and `marine_far.glb`. The near GLB holds four meshes as nodes: `stand`, `walk_a`, `walk_b`, `kneel` (about 250 triangles each: helmet, head, body, pack, legs, arms, gun). `_part` 0 uniform (side paint), 4 pack and helmet (fittings), 5 skin/metal (own colour), 6 an arm band (accent). The far model is one simple figure of about 40 triangles. Picture `assets/ui/tank_marines.png` (three figures). `tests/kinds.test.js` looks for `tank_marines.glb`: set `model: 'marine'` in `KINDS` and let the checklist test use it.
- **View:** new `src/render/infantry_view.js` (not tank_view: no hull/turret pose, no tilt). One `InstancedMesh` per pose mesh, shared by all men of both sides, with a per-instance side colour (paint, fittings, accent packed as instance attributes), so 48 men cost about 4 draw calls. Each living man is placed at `manAt(squad, i)` from the interpolated squad pose, standing on the ground (`sampleHeight`), facing the squad's heading when walking and its `turret` angle when firing. Pose: `kneel` when the squad fired in the last second, else `walk_a`/`walk_b` alternating every 0.25 m of movement (from the odometer), else `stand`. A man who dies (bit cleared) gets a short fall (rotate 90 degrees over 0.4 s) and fades out over 2 s.
- **Selection ring and route:** tank_view's ground marks work by unit; give infantry a ring of radius 2.2 m.
- **Health:** `src/ui/health_bars.js`: for infantry draw `men` pips (filled for living men) instead of a bar; the last man's own hp share as a thin bar under the pips.
- **Shots:** `mg` shots as in story 04 (tracer bursts), muzzle at kneel height.
- **Crush:** on `'crushed'`, a dust puff (combat_fx's small dirt burst) and the dropped-gear decal (a helmet and a pack, in the decal atlas or as two tiny instanced meshes that stay). Toy style, no blood.
- **Shadows:** men are too small for the movers' shadow map at most zooms; add only a contact blob (as under tanks) per man.
- **Fog fade:** `src/render/unit_fade.js` by squad.

## Audio

- Shots: `shot_mg` (story 04), at a slightly lower gain (0.8) than the buggy's.
- New `crush`: a dull crunch of gear and a thud (about 0.4 s), no voices, no gore. Two CC0 candidates (freesound: "crunch metal small", "body fall soft"). Effects bus, placed.
- Squad lost: the `cue_tank_lost` interface cue (existing).
- No engine: the soundscape skips kinds with `engine: null`.

## Bot behaviour

`src/sim/bot.js`:

- **Buying:** one squad after the workshop (or at minute 3), a second after minute 6, at most `MARINES_MAX = 2`. Their main job comes with story 03 (mines). Until then: guard duty.
- **Role `'guard'`:** squads hold a spot 20 m in front of the HQ, towards the muster, and **prefer a spot among trees** (`amongTrees`) within 20 to 40 m of that point when there is one on drivable ground; else the plain spot. They fire at what comes. They never join the strike (too slow). They go back to the HQ to refill when empty (story 03).
- **Flee vehicles:** a squad that sees an enemy vehicle within 25 m moving towards it (heading within 45 degrees of the line to the squad) gets a move order 12 m to the side, across the vehicle's heading (the side with drivable ground and no other vehicle).
- **Crush hunting:** an own vehicle that is idle or holding, with an enemy squad seen within 40 m and no enemy gun vehicle within 25 m of that squad, gets a **move order onto the squad's position** (plus its velocity times 1 s). At most one hunter per squad, re-sent every think while the squad lives and stays within 50 m. This is how the bot uses the genre rule against the player.
- Attack decisions: squads are valid focus-fire targets as today.

## Fog / vision

- `RULES.vision.marines` 50 from `EYE_INFANTRY` 1.7 m: hills hide more from them (t47 terrain-blocked vision on feat/polish).
- They are seen like any unit (`seesTank`).

## Salvage

None: no wreck.

## Repair

None. A squad that lost men stays weaker for good: lost men are never refilled and a squad has no repair door (owner: no refill). The only thing refilled at the HQ is the squad's mines (story 03).

## Damage visuals

Men fall as the squad loses hp; no smoke.

## Game log / dashboard

`bought.marines`, `lost.marines` (squads) through the kind table. New per side stats: `menLost`, `crushed` (enemy men killed by this side's vehicles) and `menLostCover` (men lost while among trees, to read the cover rule). The dashboard shows crush kills per match.

## Tests

- `tests/infantry.test.js`:
  - A squad has 3 men; at 60 hp it has 2 (the back man fell); at 1 hp 1; at 0 it is destroyed with no wreck and no grid change.
  - `manAt` gives the triangle round the centre, turned by the heading.
  - Crush: an enemy light tank driving over a standing squad at speed kills every man its body passes over, adds `'crushed'` events, and the squad is destroyed when all are gone, credited to the tank; an **own** tank steers round the squad and kills nobody; a standing enemy tank (speed below `crushSpeed`) kills nobody.
  - A vehicle's route through an enemy squad is not blocked by it; an infantry route around a tank is.
  - Hit chance: a Bison shot at a squad uses 0.6 of the normal chance; a squad's MG at a squad the normal chance; MG damage to a tank is 40 %.
  - Splash from a rocket kills a whole squad standing close in the open (with story 10); the same rocket on a squad among trees does half the damage.
  - Cover: a cannon shot at a squad among trees uses `cannonHitShare x coverShare x (1 - treeCover)` of the normal chance (floor 0.1); the same squad in the open uses only `cannonHitShare`; a tank beside the grove gets no extra cover; no new rng draws (seeded run unchanged outside trees).
  - A squad starts with `marines.mines` mines (2).
  - Determinism: crush order fixed; two runs give the same events.
  - `orderRepair` refuses infantry; no [Repair] button for them.
- Protocol: tuple `men` round-trip, `'crushed'` event visibility and `by` masking.
- `tests/bot.test.js`: a bot vehicle hunts a lone player squad with a move order onto it; a bot squad flees an approaching player tank.
- `tests/balance.test.js`: one squad vs one buggy (squad should win more often than not), one squad vs one Jackal driving over it (Jackal wins).

## Acceptance criteria

- [ ] A Moles button at the HQ, 80, builds three soldiers (carrying 2 mines) who walk out of the bay.
- [ ] They move as one unit, slowly, and fire MG bursts; MG is weak against armour.
- [ ] Each 30 hp lost drops a man; pips show the men left.
- [ ] Enemy vehicles crush men they drive over at speed; own vehicles never do and steer round them.
- [ ] No wreck, no grid block when a squad dies; a small trace stays on the ground.
- [ ] A squad among trees is hit far less often and takes half splash; in the open it is very vulnerable.
- [ ] The bot hunts squads with vehicles, keeps its own away from tanks and parks guards in cover.
- [ ] README: a Marines paragraph (the crush rule, the numbers).

## Dependencies

08, 10. (04 for `shot_mg`.)

## Out of scope

- Laying mines (story 03).
- Garrisoning buildings, riding vehicles, prone/cover behaviour, separate orders per man.
- A finer navigation grid for infantry.

## Decisions (owner, 7 December 2026)

1. **Name:** Moles (default accepted).
2. **Who crushes:** every enemy vehicle moving faster than a walk, buggy and salvage tank included (default accepted).
3. **Reinforcing:** no refill of lost men ("Q11: no"). Only mines are refilled at the HQ.
4. **Bought where:** at the HQ, no Workshop (accepted).
5. **Dodging:** squads do not scatter by themselves (default accepted).
6. **Mines and cover:** only marines lay mines, 2 per squad, refill at the HQ for 20K each; they only walk (slow, vulnerable in the open) and take much less damage among trees (owner, Q9).
