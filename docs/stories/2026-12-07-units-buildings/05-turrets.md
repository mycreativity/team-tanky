# 05 Turrets: a gun turret and a rocket turret

**Size:** M. **Model:** Sonnet (two structure kinds on story 09's system; the firing loop is the Hornet's, generalised).
**Depends on:** 09 (structures and placement). After 06 so the Workshop's radius rule exists (`near: ['hq', 'workshop']`). Splash (10) is optional.

## Goal

Owner (7 December 2026): "turrets plaatsen. rocket turret of een gun turret."

Two defensive buildings the player places himself near his base with the story-09 flow. Owner (7 December 2026): "max 4 turrets idd, maar je mag ze vrij plaatsen tot 100 meter afstand vanaf een gebouw." So at most 4 per side, placed freely within 100 m of any own building (HQ, Workshop):
- **Gun turret** (name: Badger): a cannon on a low armoured base. Straight shots, steady damage, good against light units and the buggy.
- **Rocket turret** (name: Hornet, the same weapon as the HQ's): ballistic rockets with an arc, longer range, hits hard but slowly. Good against the Bison and the HIMARS when they come close enough.

## Player-facing behaviour

- **Placing:** [Build] → the Gun turret card (150) or the Rocket turret card (200) → placement anywhere within `build.radius` (100 m) of an own finished building, the HQ or the Workshop (free choice, no fixed slots) → ✓. At most 4 turrets per side in total ("Max 4" on the card). Each rises over its build time (15 s / 18 s). The turrets themselves do not extend the area (they cannot be chained outwards).
- **Look:** gun turret: a squat octagonal concrete base about 4 x 4 m with sandbags, a rotating armoured head with one barrel (side paint on the head). Rocket turret: the same base with the Hornet head of `base_view.js` (a box launcher on a yoke). Toy-like, matching the HQ.
- **Behaviour:** once finished it fires by itself at the nearest enemy unit it **sees** (own line of sight, as tanks) within range. It cannot be ordered (no target orders, it does not move). It turns its head smoothly towards its target, as the HQ's Hornet does.
- **Selected** (tap): range circle on the ground (a ring at its range) and a line "Gun turret · 210/350". No options: **a damaged turret cannot be repaired** (owner: buildings cannot be repaired).
- **Under attack / destroyed:** story 09 (edge marker, line, ruin, soot).
- **Enemy view:** since t61 every enemy building (HQ, workshop, turret) is auto-aimed when no enemy unit is a valid auto target; a turret is a priority target on top of that, because it shoots back (see Auto-aim at turrets).

## RULES

Compare: Jackal range 30 damage 10 reload 1.0; Bison range 55 damage 50 reload 2.6; Hornet (`hq.defence`) range 35 damage 20 reload 2.5 shellSpeed 60 arc 0.3.

| Path | Default | Limit | Admin group | Explanation |
|---|---|---|---|---|
| `structure.gunTurret.hp` | 350 | more than 0 | Turrets | Health. A Bison needs 7 hits. |
| `structure.gunTurret.cost` | 150 | more than 0 | Turrets | Price to place. |
| `structure.gunTurret.buildTime` | 15 | at least 0.5 | Turrets | Seconds to rise. |
| `structure.gunTurret.range` | 45 | more than 0 | Turrets | Metres it fires (height bonus as for tanks). Outranges a Jackal (30), not a Bison (55). |
| `structure.gunTurret.damage` | 14 | 0 or more | Turrets | Damage per hit. |
| `structure.gunTurret.reload` | 1.4 | at least 0.1 | Turrets | Seconds between shots (with reload jitter). About 10 damage a second. |
| `structure.gunTurret.shellSpeed` | 100 | more than 0 | Turrets | As the tank guns. |
| `structure.gunTurret.turretRate` | 1.5 | more than 0 | Turrets | Head turn speed, rad/s. |
| `structure.gunTurret.muzzleHeight` | 2.4 | 0 or more | Turrets | From the model. |
| `structure.gunTurret.crater` | 0.8 | 0 or more | Turrets | Looks only. |
| `structure.rocketTurret.hp` | 300 | more than 0 | Turrets | Health. |
| `structure.rocketTurret.cost` | 200 | more than 0 | Turrets | Price to place. |
| `structure.rocketTurret.buildTime` | 18 | at least 0.5 | Turrets | Seconds to rise. |
| `structure.rocketTurret.range` | 60 | more than 0 | Turrets | Metres it fires. Outranges a Bison (55), not a HIMARS (110). |
| `structure.rocketTurret.minRange` | 8 | 0 or more | Turrets | It cannot hit units right next to it. |
| `structure.rocketTurret.damage` | 30 | 0 or more | Turrets | Damage per rocket. |
| `structure.rocketTurret.reload` | 3.0 | at least 0.1 | Turrets | Seconds between rockets. About 10 damage a second. |
| `structure.rocketTurret.shellSpeed` | 60 | more than 0 | Turrets | As the Hornet's. |
| `structure.rocketTurret.arc` | 0.3 | 0 to 1 | Turrets | As the Hornet's. |
| `structure.rocketTurret.splash` | 2 | 0 or more | Turrets | Splash radius (story 10; 0 if 10 is not built yet). |
| `structure.rocketTurret.splashShare` | 0.5 | 0 to 1 | Turrets | |
| `structure.rocketTurret.turretRate` | 1.2 | more than 0 | Turrets | |
| `structure.rocketTurret.muzzleHeight` | 2.8 | 0 or more | Turrets | |
| `structure.rocketTurret.crater` | 0.8 | 0 or more | Turrets | |
| `turretCap` | 4 | whole number, at least 0 | Turrets | Turrets per side in all (both kinds). |
| `vision.gunTurret` | 50 | 0 or more | Vision | |
| `vision.rocketTurret` | 60 | 0 or more | Vision | |

Footprints (table in `src/sim/structures.js`): both `length 4, width 4, height 3`, `near: ['hq', 'workshop']`, `cap` handled by `turretCap` across both kinds (add a `group: 'turret'` field and count the group).

## Sim changes

1. **Kinds** in `STRUCTURES`: `gunTurret`, `rocketTurret` with `gun: true`, `vision: true`, `group: 'turret'`.
2. **One defence loop.** `src/sim/hq_defence.js` `stepHqDefence(match)` fires each live HQ at the nearest enemy unit it sees in range. Generalise to `stepDefences(match)`: the HQs (rule `RULES.hq.defence`, as today) **and** every finished, non-ruined turret (rule `RULES.structure[kind]`), in that order (HQs first, then structures by id). Same parts: reload countdown, target pick (nearest enemy unit with `gap <= range`, `gap >= minRange`, not in a door, line of sight from the launcher point at `muzzleHeight` through `lineClear` with wrecks and the structure boxes of story 09, excluding the turret's own box), then `fireShell(match, turret, target, {...rule, muzzleForward: 0}, from)`.
   - The turret's head turn: today the HQ launcher turns only in the view (`base_view.js` turns to "the sim's pick, without the sight test"). For turrets add a sim `turret` angle and turn it at `turretRate` (`turnTurret` in drive.js), and fire only within `AIM_TOLERANCE`, so a turret has a real reaction time against a fast buggy. Keep the HQ as it is (no behaviour change).
   - `hqEnemyInRange` (for `matchBusy`) covers turrets too.
3. **Auto-aim at turrets.** In `stepCombat`'s target loop, units also consider enemy finished turrets that their side has seen (`seen[side]`, story 09; a sight line can reach past the side's vision radius with the height bonus, so do not rely on range alone), in range and in sight (`canSeeBase`-style line to the footprint with `baseAimPoint`). Ordered targets come first as today; then the nearest enemy unit; then (t61, already built in `stepCombat`) the nearest enemy building, where a seen finished turret counts before a workshop or HQ (turrets shoot back). The turret gun reuses the HQ gun's lock loop (`stepHqDefence`, `hq.lock`: keep the nearest valid target until it is destroyed, out of range or out of sight, then pick again).
4. **Placement rule:** `canPlace` (story 09) with `near: ['hq', 'workshop']`: within `build.radius` (100 m) of the footprint of an own finished HQ or Workshop, anywhere in that area. Turrets are not anchors. `orderPlace` refuses `'cap'` when the side's live turrets (both kinds) reach `turretCap`.
5. **Shooter ids:** turret shots use the structure id as the shooter (positive, ≥ `STRUCTURE_ID`). `stats.js` `sideOf(match, id)` must find structures (today: HQ by negative id, tanks by search). `maskEvent` in vision.js: a turret is a building; once seen it is public, so do not mask its id (like the HQ launcher).
6. **Determinism:** turrets fire in id order after the HQs; same rng draws as any `fireShell`.

## Protocol

- Structures (story 09 tuple) get `turret` (head angle, 1/1000 rad) for turret kinds, so the view turns the head to the sim's angle.
- Shots: existing `'shot'` events with the structure's id; rockets with `arc`.
- Fog: story 09's "once seen" rule. A shot from an unseen turret still sends the `'shot'` event when its landing point is in vision (existing rule), id masked if the turret is not yet seen.

## Rendering

- **Models:** in `tools/blender/kit/buildings.py` (story 06's script): `turret_gun` and `turret_rocket` (near + `_far`), nodes `base` and `head` (yaw pivot), the gun turret also `barrel` (recoil, merged if simpler). The rocket head copies the look of `hornetGeometry()` in `base_view.js` so the two read as the same weapon (or move that geometry into the model and draw both from it). Budget about 1,500 triangles near. Build-card pictures `assets/ui/build_gunTurret.png`, `build_rocketTurret.png`.
- `structure_view.js`: head yaw from the sim `turret`; rocket head pitch from `launchPitch(e)` on its `'shot'` events, as base_view does for the Hornet.
- **Range ring** when selected: the draped ground-mark mesh (tank_view.js) or a ring in structure_view.
- **Muzzle flash** and rocket trails: existing `combat_view.js` paths (a shot event with or without `arc`).

## Audio

- Gun turret shot: `shot_heavy` at a slightly higher rate (a per-shooter rate in `mix.js`: turrets 1.1).
- Rocket turret shot: `shot_rocket` from story 01 (if 01 is not built yet: `shot_light`, as the Hornet today).
- Head turning: silent.
- Placement / finished / destroyed: story 09.

## Bot behaviour

`src/sim/bot.js`:

- **When:** after its Workshop (or at minute 5 without one), when money is above `RESERVE + cost` and it has fewer than 2 turrets. A third and fourth only when its HQ lost health in the last 60 s.
- **Which:** a gun turret first. A rocket turret when it has seen an enemy Bison or HIMARS in the last 60 s.
- **Where:** `pickSite(match, side, kind, 'front')` (story 09): within the 100 m radius, on the side of the HQ facing the enemy's usual approach (the bot's muster direction), preferring higher ground (more range through the height bonus) and spots that see the road.
- **Repair:** none (buildings cannot be repaired).
- **Countering the player's turrets:** the strike already attacks what shoots it (auto-aim now includes turrets). Add: the bot's artillery (story 01) gets an attack order on a seen enemy turret within its range when no enemy unit is in range.

## Fog / vision

Turrets are vision sources (`vision.gunTurret` 50, `vision.rocketTurret` 60) from the base eye height. They fire only on their own line of sight.

## Salvage

None: ruins are not towable (story 09).

## Repair

None: turrets cannot be repaired (owner). A lost turret is replaced by placing a new one (a free slot under `turretCap`).

## Damage visuals

Story 09 smoke and ruin; the head of a destroyed turret tilts and its barrel droops (pose only).

## Game log / dashboard

`built.gunTurret`, `built.rocketTurret` (story 09). New per side stat: `turretKills` (units destroyed by turrets). The dashboard shows turrets built per match and their kills.

## Tests

- `tests/turrets.test.js`:
  - A finished gun turret fires at the nearest enemy unit in range and in sight; not at one behind a rock; not while under construction; not after it is a ruin.
  - The head turns at `turretRate` and fires only when aimed (a buggy circling at speed takes fewer hits than a parked one).
  - Rocket turret: arc shots, no fire inside `minRange`, splash when story 10 is in.
  - `turretCap` counts both kinds (a fifth is refused `'cap'`); a turret may stand 95 m from the HQ and not 105 m; placement within 100 m of the workshop works; a turret is not an anchor for the next one; no repair order exists for a turret.
  - Enemy tanks auto-aim at a turret, and at a workshop or HQ when no unit is a target (t61); a turret's gun keeps its lock until the target is gone.
  - Stats: a kill by a turret counts for its side (`sideOf` with a structure id) and in `turretKills`.
  - The HQ's Hornet behaves exactly as before (seeded comparison).
- `tests/bot.test.js`: the bot places a gun turret on the enemy-facing side of its HQ.

## Acceptance criteria

- [ ] Both turrets can be placed (story-09 flow), freely within 100 m of the HQ or the Workshop, max 4 in all.
- [ ] They fire by themselves at what they see in range, turning their heads.
- [ ] Gun turret: straight shots; rocket turret: arcs, min range, splash.
- [ ] Enemy units return fire at turrets.
- [ ] The bot builds and places them sensibly.
- [ ] README: a Turrets paragraph.

## Dependencies

09; after 06. (10 for the rocket turret's splash; 01 for `shot_rocket`. Both optional.)

## Out of scope

- Ordering a turret to a target, upgrading turrets, walls.

## Decisions (owner, 7 December 2026)

1. **Names:** Badger (gun turret) and Hornet (rocket turret), accepted.
2. **Where:** "je mag ze vrij plaatsen tot 100 meter afstand vanaf een gebouw": anywhere within 100 m of an own building (HQ or Workshop).
3. **How many:** max 4 per side ("idd").
4. **Auto-aim:** enemy units fire at buildings (turrets first) by themselves when no unit is a target (default accepted; t61).

## Built (t62)

All acceptance items built. Deviations: card and line names are Badger / Hornet (owner-accepted); a turret counts before other buildings for auto-aim only when finished; minRange < range is enforced in checkDiff; `shot_rocket` added; the bot (interim, the owner is replacing the scripted bot) builds turrets only while its HQ was hit in the last 60 s (two-at-once gave 0-1 base kills on island_03); no artillery counter (story 01 not built).
