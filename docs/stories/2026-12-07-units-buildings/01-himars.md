# 01 HIMARS: wheeled rocket artillery (name: Scorpion)

**Size:** L. **Model:** Opus (a new firing mode: stand still, deploy, volley, indirect fire on what the side sees; balance against the HQ; bot use and counter).
**Depends on:** 08 (kinds), 09 + 06 (built at the Workshop **after its level-2 upgrade**), 10 (splash). Reuses the Hornet's ballistic rockets (`fireShell` with `rule.arc`, `combat_view.js` rocket trails).

## Goal

Owner (7 December 2026): "een soort HIMARS eenheid". His answers: volley yes, it can hit the base yes. My proposal he accepted: a wheeled rocket launcher with long range that must stand still to fire, reusing the Hornet's ballistic rockets.

The earlier spec (2026-12-06) already had a "rocket tank: expensive, long range about 70 m, slow reload, high damage, a minimum range of about 15 m", unlocked by a level-2 factory upgrade. The HIMARS is that unit, made into artillery: longer range, a volley, and fire on anything its side can see. The owner kept the upgrade (7 December 2026: "ik wil die fabrieks upgrade wel"), so the HIMARS needs the Workshop **at level 2** (story 06). He accepted every other default of this story (name Scorpion, no "HIMARS" on screen, strength as proposed, fire on what the side sees, visible 6 s after a volley, no friendly fire).

## Player-facing behaviour

- **Buying:** a button in the buy panel, picture `assets/ui/tank_artillery.png`, price 300K, locked with "Needs Workshop" until a Workshop stands and with "Needs Workshop upgrade" until it is level 2 (story 06: 200K money, 20 s). Built at the Workshop in 20 s, drives out of its door. The first Scorpion costs 800K in all and arrives about minute 5.
- **Look:** a six-wheeled truck (about 7 x 3 m): an armoured cab in front, a box-shaped launcher pod with six tube openings on a turntable at the back, four stabiliser legs folded along the sides. The side paint on cab and pod. Driving, the pod lies flat facing back over the cab roof (toy-like silhouette, not a replica of the real vehicle).
- **Deploying:** whenever it stands still (no route) for 0.5 s, it deploys by itself: the legs swing down to the ground, the pod turns and lifts. That takes 3 s (`deployTime`). It fires only when deployed. A move order packs it first (2 s, `packTime`: pod down, legs up) and then it drives. The options bar shows a state line: "Deploying", "Ready", "Reloading 12 s", "Packing". No extra button is needed (owner accepted: no [Hold fire] toggle).
- **Firing:** a volley of 6 rockets, one every 0.3 s, high arcs (like the Hornet's, higher), smoke trails, a launch flash and dust thrown up behind the pod. Then a long reload (18 s). The rockets land with splash (story 10).
- **What it fires at (indirect fire):** unlike every other unit, it does **not** need its own line of sight. It may fire at any enemy unit **its side can see** (fog of war: `visibleTo` for its side, which includes hills since t47), inside its range and outside its minimum range. So a Hare (story 04) or any unit spotting for it lets it hit things behind a hill. That is the point of the unit.
- **Auto-fire:** deployed and without an order, it fires at the nearest enemy unit its side sees within range (t61: and, with no unit in range, at an enemy building by itself, like every gun unit).
- **Attack order:** tap an enemy unit or building (including the enemy HQ, which is always visible) with it selected. Out of range, it drives to a firing spot at 80 % of its range (the chase rules of `combat.js`, `ATTACK_RING`), stops, deploys and fires volleys until the target is gone or out of its side's vision. A target inside the minimum range: it drives away to a firing spot (the same ring logic; the ring is outside the minimum range by construction).
- **Minimum range:** 25 m. An enemy that gets closer is safe from it. Its own defence is nil: escort it.
- **Firing reveals it:** for 6 s after each volley it is visible to the enemy wherever it is (a launch is hard to hide). The enemy's fog shows it; the enemy can order an attack on it.
- **Feedback:** the rockets' whoosh, an amber ring on the target as for any attack (dashed is not used: it never needs own sight; the ring is solid while the side sees the target).

## RULES

New kind key `artillery`. Compare: Bison range 55, damage 50, reload 2.6; Hornet `hq.defence` range 35, damage 20, reload 2.5, shellSpeed 60, arc 0.3.

| Path | Default | Limit | Admin group | Explanation |
|---|---|---|---|---|
| `artillery.hp` | 90 | more than 0 | Scorpion | Health. Weaker than a Jackal (110): it must stay behind the line. |
| `artillery.speedFactor` | 0.9 | more than 0 | Scorpion | Times the ground speed. A bit quicker than a Bison (0.8). |
| `artillery.range` | 110 | more than 0 | Scorpion | Metres it can fire, on level ground. Twice the Bison's. Higher: safer artillery, sieges from farther. |
| `artillery.minRange` | 25 | 0 or more | Scorpion | Metres inside which it cannot fire. Higher: easier to rush. |
| `artillery.damage` | 22 | 0 or more | Scorpion | Damage per rocket that hits (6 per volley). |
| `artillery.volley` | 6 | whole number, at least 1 | Scorpion | Rockets per volley. |
| `artillery.volleyGap` | 0.3 | 0 or more | Scorpion | Seconds between two rockets of a volley. |
| `artillery.reload` | 18 | at least 0.1 | Scorpion | Seconds from the last rocket of a volley to the next volley. |
| `artillery.shellSpeed` | 45 | more than 0 | Scorpion | Rocket speed along its arc, m/s (Hornet 60). Slower: more time to dodge. |
| `artillery.arc` | 0.45 | 0 to 1 | Scorpion | Apex height of the arc as a share of the distance (Hornet 0.3). Looks, and longer flight. |
| `artillery.missSpread` | 8 | 0 or more | Scorpion | Extra metres a missed rocket may land beyond its target (shells use MISS_SPREAD, 5). |
| `artillery.splash` | 3.5 | 0 or more | Scorpion | Splash radius, metres (story 10). |
| `artillery.splashShare` | 0.5 | 0 to 1 | Scorpion | Share of the damage at the centre of the splash. |
| `artillery.buildingShare` | 0.5 | 0 to 1 | Scorpion | Share of its damage a rocket does to buildings and the HQ. Keeps a lone launcher from flattening a base: see Balance. |
| `artillery.deployTime` | 3 | 0 or more | Scorpion | Seconds to set up after it stops. |
| `artillery.packTime` | 2 | 0 or more | Scorpion | Seconds to pack before it drives. |
| `artillery.revealTime` | 6 | 0 or more | Scorpion | Seconds the enemy sees it after it fires. 0: it stays hidden in the fog. |
| `artillery.bodyRadius` | 3.4 | more than 0 | Scorpion | Half its length, metres. |
| `artillery.turretRate` | 0.8 | more than 0 | Scorpion | How fast the pod turns, rad/s. |
| `artillery.muzzleForward` | 0 | 0 or more | Scorpion | From the model (pod centre). |
| `artillery.muzzleHeight` | 3.0 | 0 or more | Scorpion | From the model (pod when raised). |
| `artillery.crater` | 1.2 | 0 or more | Scorpion | Crater of a rocket, metres. Looks only. |
| `artillery.uphillK` | 2.2 | 0 or more | Scorpion | A heavy truck on hills. |
| `artillery.waterFactor` | 1 | more than 0 | Scorpion | (story 04's rule) no water bonus. |
| `cost.artillery` | 300000 (300K) | more than 0 | Money and buying | The most expensive unit. |
| `buildTime.artillery` | 20 | at least 0.5 | Build queue | Seconds at the Workshop (level 2). |
| `vision.artillery` | 40 | 0 or more | Vision | It sees little itself: it needs spotters. |

### Balance (the top risk)

The enemy HQ is always visible, and today every shell at an HQ hits with no draw (`fireShell`: `atHq`). A HIMARS at 110 m outranges the Hornet (35 m) by far. So one HIMARS could siege the HQ with no spotter and no answer from the base. Numbers with the defaults: a volley does `6 x 22 x 0.5 = 66` to the HQ, one volley every about 20 s (18 s reload plus the volley), so about 3.3 hp a second. The HQ's 1500 hp then last about 7.5 minutes against one launcher, 3.8 against two. A Bison does `50 / 2.6 = 19` a second at 55 m but must face the Hornet.

Mitigations in this story (defaults, all tunable):

- `buildingShare` 0.5.
- Rockets at a building **do** draw for a hit (not the HQ's sure hit): use the normal hit chance with distance (`hitChance` measures to the HQ centre, the range check uses the footprint gap). At 110 m that is about 45 %; an attack order parks it at `ATTACK_RING` 0.8, about 88 m, where it is about 55 %. One volley cycle is 1.5 s of rockets plus 18 s reload. So one launcher does about 1.5 to 1.9 hp a second to an HQ: **about 13 to 17 minutes alone**, longer than a match.
- `revealTime` 6 s: every volley shows the enemy where it is.
- It is fragile (90 hp) and has a minimum range.

Run `node tools/balance.mjs --bots` with and without artillery and report the share of matches ended by the base (`reason: 'base'`) and the median length. The owner decides from that.

## Sim changes

1. **Kind entry** (`src/sim/kinds.js`): `artillery: { class: 'vehicle', gun: 'rockets', buyAt: 'workshop', needLevel: 2, code: 5, engine: 'heavy', shot: 'rocket' }`; RULES, limits, EXPLAIN, `UNIT_NAMES.artillery = 'Scorpion'` (proposal).
2. **Deploy state** on the tank (`createTank` in drive.js): `deploy: 0` (0 packed, 1 deploying, 2 deployed, 3 packing) and `deployT` (seconds into the current change). Only artillery uses it.
   - In `stepMatch` (match.js), before driving: a packed artillery with no path and speed 0 for 0.5 s starts deploying; deploying counts to `deployTime`, then deployed. A deployed or deploying artillery with a path starts packing (a deploying one packs from where it got to, so `deployT` turns into the same share of `packTime`); while not packed its speed factor is 0 (it does not drive, the route waits). When packed it drives on.
   - So "a move order packs it first" falls out: `orderMove` sets the path as for every tank; the step holds it until packed.
3. **Firing gate** in `stepCombat` (combat.js): for a kind with `gun: 'rockets'`:
   - Fire only when `deploy === 2`.
   - **Targets:** any live enemy unit with `visibleTo(match, t.side, o.x, o.z)` (vision.js), distance between `minRange` and the effective range (height bonus as for all), **no `sees()` call**. The ordered target first, else the nearest. HQs and structures only by order. Do not call `visibleTo` per pair per step: compute the side's visible enemy list once per step per side (or every 0.25 s, like `SIGHT_EVERY`) and reuse it.
   - The turret (pod) turns at `turretRate` as for every gun; it fires when aimed within `AIM_TOLERANCE`.
4. **Volley:** on firing, set `t.volley = { left: volley, next: 0, target: id, at: {x, z} }`. Each step: `next -= SIM_DT`; when `next <= 0` and `left > 0`, fire one rocket with `fireShell(match, t, target, rule)` and `next += volleyGap`, `left--`. If the target died or left the side's vision mid-volley, the rest of the volley goes to its last point `at`: add `fireAt(match, shooter, point, rule)` in combat.js (a shell with `hit: false` and a miss draw around the point; it still splashes). The reload starts after the last rocket: `fireShell` sets `reload`; for a volley set `reload` only on the last rocket (pass a flag, or set `t.reload = rule.reload * jitter` after the volley ends). **Rng order:** each rocket draws exactly as `fireShell` does today (one hit draw, then two miss draws only on a miss), and one jitter draw at the end of the volley. All in `match.tanks` order inside `stepCombat`. Write it down in the combat.js header.
5. **Hit chance and miss spread:** `hitChance` as for every shell, with `rule.range`. The miss spread uses `rule.missSpread ?? MISS_SPREAD`.
6. **Buildings:** for `gun: 'rockets'` the HQ/structure hit is drawn (not the sure hit), and the damage is `damage * buildingShare`. Put both on the shell (`hit`, `damage`) in `fireShell`, so `land()` needs no kind check.
7. **Splash:** `splash`, `splashShare` copied onto the shell, `land()` calls `blast()` (story 10).
8. **Reveal:** `t.revealUntil = match.time + revealTime` when a volley starts. `src/sim/vision.js` `seesTank(match, side, tank)`: also true when `tank.revealUntil > match.time`. The protocol's per-side tank filter goes through `seesTank`, so the enemy gets the tuple for those seconds.
9. **Attack chase:** `orderAttack` and `follow`/`chase` in combat.js use `rule.range` and the target's visibility. For artillery, "in range" means within range, beyond `minRange`, and visible to the side (not `sees`). The firing spot ring at `ATTACK_RING x range` (check the constant: it must stay above `minRange`, so assert `ATTACK_RING * range > minRange + 5`).
10. **matchBusy**, **hasGun**: work (range > 0).
11. **Determinism:** covered above; the side's visible list is computed in a fixed order.

## Protocol

- Tank tuple: add `deploy` (0..3) and `deployT` rounded to 1/100 at the end (0 for other kinds). The reload left is not sent to the enemy (as today); for the own side, add `reload` so the options bar can show "Reloading 12 s" (own tanks only; the enemy's tuple gets 0).
- Shells: the existing shell tuple with `arc`, plus `splash` (story 10).
- The `'shot'` event carries `arc` already. Volley rockets are separate shots.
- Fog: `seesTank` with `revealUntil` (above). A `'shot'` from a hidden launcher is sent when either end is in vision (existing rule), with the id masked (`maskEvent`). The reveal makes the launcher itself visible for 6 s anyway.

## Rendering

- **Model:** `tank_artillery` in `tools/blender/kit/tanks.py` (near + far). Nodes: `hull`, `turret` (the turntable, yaw), `pod` (pitch pivot on the turntable; the six tube mouths face +X), `leg_fl/fr/rl/rr` (pivots at the hull sides). Parts: `0` cab and hull, `1` tyres, `2` turntable, `3` pod, `4` legs and racks, `5` metal, `6` a stripe on the pod. Budget about 2,500 triangles near, 500 far. `assets/ui/tank_artillery.png`.
- `src/render/tank_view.js`: today the gun is merged into the turret (two meshes per tank). The artillery needs the pod and legs as separate meshes (3 + 4 legs). Keep the legs as one mesh with a vertex-shader rotation per leg index if draw calls matter, or accept 4 more draw calls per HIMARS (few on the island).
- **Pose from `deploy` and `deployT`:** packed: pod pitch 0, facing back; deploying: legs rotate down over the first 60 % of `deployTime`, then the pod lifts to its launch pitch (the pitch of the next shot, `launchPitch` in hq_defence.js) over the rest; packing reverses. The pod yaw follows the sim's `turret`.
- **Rockets:** shells with `arc`, drawn by `combat_view.js` `rocketTrail` (already used by the Hornet). Launch: a flash at the tube, a short backblast dust puff on the ground behind the pod (new small effect in `combat_fx.js`, a few brown puffs, phone-capped by `FX_PRESET`).
- **Impact:** the splash-scaled blast (story 10), a 1.2 m crater.
- **Wreck:** the burnt model, pod down.

## Audio

- **New `shot_rocket`:** a launch whoosh with a short ignition crack (about 0.8 s), two or three CC0 candidates in `tools/audio/sounds.json` (freesound searches: "rocket launch whoosh", "firework launch"). Effects bus. The Hornet's launches use it too (today they play `shot_light`; check `src/audio/mix.js` for HQ ids, `kindOf` of a negative id). Six in 1.5 s must not machine-gun: the voice repeat guard (40 ms) is fine; add per-shot pitch variation (the mix already varies).
- **New `deploy_servo`:** a hydraulic whine and a clunk when the legs touch (about 1.5 s), played at the start of deploying and, reversed or a second variant, packing.
- Impact: `miss_land` (the deep variant) and `hit_armour`.
- Budget: about 60 KB together.

## Bot behaviour

`src/sim/bot.js`:

- **Buying:** once its Workshop is **level 2** (the bot upgrades from minute 4: story 06), at most `ARTY_MAX = 1` (2 after minute 9 when it is losing on HQ damage), when money is at least `cost.artillery + RESERVE`.
- **Role `'artillery'`:** never joins the muster or strike as a normal tank. It holds a spot 15 m behind the muster point (towards its own HQ) while the bot's side sees no enemy in its range.
- **Fire support:** deployed, it fires by itself at what the side sees (auto-fire). The bot only moves it: when the strike starts, it follows the strike group at about 80 m behind it; when the strike group is within 120 m of the enemy HQ, it gets an attack order on the HQ from a spot 100 m from the HQ footprint (outside the Hornet's 35 m) and keeps it while at least 2 strike tanks live.
- **Safety:** if an enemy gun unit is seen within 45 m of it, it gets a move order back towards its own muster (packs and leaves). It never stands alone in front.
- **Spotting:** the scout (story 04) is sent to watch the area the artillery would hit.
- **Counter (the bot against a player's HIMARS):** when the bot's side is hit by a rocket from a unit it now sees (the reveal), it remembers the launcher's position for `SEEN_FOR` and sends its two nearest fast units (Hares first, then Jackals) with an attack order if the launcher is within 150 m of them and no more than one enemy gun unit is seen near it. It also stops its own groups from standing still in a cluster under fire: after a splash hit, units with no target move 8 m apart (spread order).

## Fog / vision

- Its own vision is small (40 m). It fires on its side's vision (feat/polish t47: terrain-blocked).
- It becomes visible to the enemy for `revealTime` after each volley (`seesTank`).
- The enemy HQ is always visible, so it can always be ordered to fire at it (owner: "can hit the base yes").

## Salvage

It leaves a wreck like every vehicle, towable. Worth `300 x 0.35 = 105` own and `300 x 0.25 = 75` enemy: the richest wreck. Body radius 3.4.

## Repair

At the Workshop's repair door (story 06), manually, for money per hp (story 07: 2.17 per hp, about 195 for a full repair of 90 hp).

## Damage visuals

The standard smoke shares. When destroyed, the pod's rockets "cook off": two or three small extra pops over 1.5 s after the kill blast (view only, seeded by the tank id). Optional polish; skip if time is short.

## Game log / dashboard

`bought.artillery`, `lost.artillery` through the kind table. New per side stats: `volleys` (count) and `artyDamage` (damage dealt by rockets to units and buildings, splash included). The dashboard shows them, plus the share of matches won by `'base'` where the winner had artillery.

## Tests

- `tests/artillery.test.js`:
  - It does not fire while packed, deploying or packing; it deploys 0.5 s after stopping and is ready after `deployTime`.
  - A move order while deployed: it packs for `packTime`, then drives.
  - It fires at an enemy it cannot see itself but its side sees (a friendly scout near the enemy, a hill between), and not at one its side cannot see.
  - It never fires at an enemy inside `minRange`; an attack order on one makes it drive out to a firing spot.
  - A volley fires `volley` rockets `volleyGap` apart, then reloads; the rng draw order is as documented (seeded match, fixed expected outcome list).
  - The target dying mid-volley: the rest land at its last point.
  - Rockets at the HQ draw for a hit and do `damage x buildingShare`.
  - Splash damages a second enemy near the target.
  - Reveal: the enemy `seesTank` it for `revealTime` after a volley, and the protocol sends its tuple to the enemy in that window only.
- `tests/bot.test.js`: the bot buys one after its Workshop is upgraded to level 2 (never at level 1) and never deploys it within 45 m of a seen enemy gun unit.
- A Scorpion buy at a level-1 Workshop is refused `'locked'`; at level 2 it is queued.
- `tests/balance.test.js`: a small seeded run with artillery stays within the expected base-kill share (record after tuning).
- Protocol: `deploy`, `deployT`, own `reload` round-trip.

## Acceptance criteria

- [ ] The Scorpion is locked until the Workshop is upgraded to level 2, costs 300K, builds there in 20 s.
- [ ] It only fires when deployed; it deploys by itself when it stops and packs when ordered to move.
- [ ] A volley of 6 rockets in high arcs with trails, then an 18 s reload.
- [ ] It hits what its side sees, behind hills, with a scout spotting; not inside 25 m.
- [ ] It can be ordered onto the enemy HQ and damages it at half strength with a hit draw.
- [ ] After a volley the enemy sees it for 6 s.
- [ ] The bot uses it behind its strike and hunts the player's.
- [ ] Balance run reported (base-kill share and median length with and without artillery).
- [ ] README: the unit, the firing rules, the reveal.

## Dependencies

08, 09, 06, 10. (04 for the bot's spotting; not required to build.)

## Out of scope

- Manual target-the-ground orders (fire at a map point). The volley's rest-to-last-point rule is the only ground fire.
- Different rocket types, reload trucks, counter-battery radar.

## Decisions (owner, 7 December 2026)

All accepted as proposed ("neem verder alle standaarden over, die zijn prima"), except the upgrade, which he wants:

1. **Name:** Scorpion; "HIMARS" is not shown on screen.
2. **Base siege:** strength as proposed (half damage to buildings, hit draws, about 13 to 17 minutes for one launcher alone). The balance run still reports the numbers.
3. **Indirect fire:** it fires at anything its side sees.
4. **Reveal after firing:** visible to the enemy for 6 s after each volley.
5. **Hold fire:** no toggle, it auto-fires.
6. **Friendly fire:** off (story 10).
7. **Workshop upgrade:** needed. The HIMARS unlocks at Workshop level 2 (story 06).

## Owner decisions, 8 December 2026 (these win over everything above)

Owner's words: "wbt HIMARS, ik zie een tactisch spel voor me waarbij er raketsalvo's afgevuurd kunnen worden, 2 stuks. Met een upgrade via de workbuilding kunnen dat 3 raketten tegelijk worden. Herlaadtijd is lang. Ook moet een HIMARS eerst even 'uitklappen', staanders komen uit de zijkanten bij de wielen voor stabiliteit. De rocket barrels achterop de vrachtwagen wordt omhoog gezet en dan pas kun je hem gebruiken. HIMARS kan het hele eiland raken. HIMARS heeft relatief klein line-of-sight. Met een buggy kun je dan snel verkennen bij de tegenstander waar interessante doelen staan. Dan de HIMARS selecteren en mikken op een plek waar de raket salvo moet neerkomen. HIMARS schiet dus niet automatisch."

Built as:
- **Manual fire only.** The Scorpion never auto-fires (no auto-target, no chase, no side-vision targeting: the old "fires at anything its side sees" decision is replaced). The player selects it, taps [Fire] (or a fire mode in its options bar) and taps a ground point; the volley lands there. Any point on the island may be targeted, also under fog (scouting with a Hare tells you where to aim). The bot does the same through the macro model: it picks a target point from what its side has seen.
- **Volley of 2 rockets**, 3 after an upgrade bought at the Workshop (a Workshop upgrade beyond level 2, e.g. "Rocket rack", default 200K money / 20 s, shown on the building). Long reload (default 30 s). Rockets scatter a little around the aim point (default spread grows with distance, a few metres) and use splash (story 10 `blast()`). Default damage per rocket 60, splash 5 m; tune with a balance run.
- **Deploy before firing.** It must stand still and unfold: stabiliser legs come out of the sides by the wheels, then the rocket pod on the back raises; only then it can fire (default 4 s). Moving folds it back (default 3 s, legs in, pod down) and cancels a pending fire order. All visible on the model (animated legs and pod).
- **Range: the whole island.** No minimum range beyond a small safety distance (default 25 m).
- **Small line of sight** (default 30 m vision).
- Keep from earlier decisions: built at the Workshop level 2, the 6 s reveal to the enemy after each volley, half damage to buildings, "HIMARS" never shown on screen (name Scorpion).
