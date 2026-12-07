# 04 Recon buggy (proposed name: Hare)

**Size:** M. **Model:** Sonnet (a new kind on existing rails, plus one router change).
**Depends on:** 08 (unit kind table). **Adds shared pieces:** a per-kind water factor in driving and routing, the `shot_mg` sound (story 02 reuses it).

## Goal

Owner (7 December 2026): "een light-buggy voor reconnaisance. light gun on top. snel wagentje, rijdt makkelijk door water, en relatief snel berg op. goedkoop. maar snel kapot."

A cheap, very fast, fragile scout. It sees farther than any other unit, crosses inland water well and climbs hills with little loss of speed. Its light gun annoys and finishes off. It is not a fighter. Its job is to give vision: to the player, to the HIMARS (story 01, which fires at anything its side sees) and against mines (story 03).

## Player-facing behaviour

- **Buying:** a fourth buy button at the HQ (bottom right), picture `assets/ui/tank_buggy.png`, price 60. It is the cheapest unit, so it is usually the first affordable button. Queued and built like every unit (`src/sim/build.js`), it drives out of the HQ's bay door.
- **Look:** a small open four-wheeled buggy (about 3.6 x 2.0 m), roll cage, big soft tyres, a pintle-mounted light machine gun on a ring above the cage, a whip antenna with a small side-coloured pennant. Toy-like low poly like the other units (tools/blender/kit/tanks.py style). The body shows the side paint; the cage is metal.
- **Driving:** clearly the fastest thing on the island (about 12 m/s on grass, against the Jackal's 9). It bounces a little (view-only pose wobble, see Rendering). In standing water it throws a bigger spray fan and keeps going at about 7.5 m/s, against the Jackal's 2.6. Uphill it slows far less than the tanks.
- **Orders:** like every gun unit: tap to select, tap ground to move, tap enemy to attack. Double-tap selects all buggies on screen. [All] includes them.
- **Fighting:** it fires short bursts: one sim shot every 0.5 s, drawn as a three-round burst of small tracers. It auto-fires at enemies in range like every unit.
- **Fragile:** one Bison hit (50) kills it. Five Jackal hits kill it. Damage smoke shows early because its hp is low (same shares as tanks).
- **Feedback:** the select cue as for any unit. Its engine sound is a higher, buzzier version of the light engine.

## RULES (proposed)

New kind key `buggy`. Values are relative to `RULES.light` (hp 110, speedFactor 1.3, range 30, damage 10, reload 1.0, vision 70, cost 100, buildTime 8).

| Path | Default | Limit | Admin group | Explanation |
|---|---|---|---|---|
| `buggy.hp` | 50 | more than 0 | Hare | Health at the start. One Bison hit (50) kills it: cheap and fragile by design. |
| `buggy.speedFactor` | 1.7 | more than 0 | Hare | Times the ground speed (grass 7 m/s, so about 12 m/s). Higher: an even faster scout. |
| `buggy.range` | 25 | more than 0 | Hare | Gun range on level ground, metres. Shorter than the Jackal's 30: it should not win duels. |
| `buggy.damage` | 4 | 0 or more | Hare | Damage per sim shot (a drawn burst). About 8 damage a second: a nuisance, not a killer. |
| `buggy.reload` | 0.5 | at least 0.1 | Hare | Seconds between bursts. |
| `buggy.shellSpeed` | 140 | more than 0 | Hare | Tracer speed, m/s. |
| `buggy.bodyRadius` | 1.9 | more than 0 | Hare | Half its length as a circle, metres. |
| `buggy.turretRate` | 3.0 | more than 0 | Hare | The gun ring turns fast (rad/s). |
| `buggy.muzzleForward` | 0.4 | 0 or more | Hare | Muzzle point along the gun, metres (from the model). |
| `buggy.muzzleHeight` | 2.1 | 0 or more | Hare | Muzzle height above the ground, metres (from the model). |
| `buggy.crater` | 0.25 | 0 or more | Hare | A miss leaves a scuff, not a crater. Looks only. |
| `buggy.uphillK` | 0.9 | 0 or more | Hare | How much uphill slows it: a 20 % grade leaves 82 % of its speed (Jackal 68 %). "relatief snel berg op". |
| `buggy.waterFactor` | 2.2 | more than 0 | Hare | Times the water speed cap (standing water 2 m/s, deep fords 1.2 m/s). With speedFactor 1.7: about 7.5 m/s in standing water. "rijdt makkelijk door water". |
| `cost.buggy` | 60 | more than 0 | Money and buying | Price. "goedkoop". |
| `buildTime.buggy` | 5 | at least 0.5 | Build queue | Seconds to build. |
| `vision.buggy` | 85 | 0 or more | Vision | Metres it sees round itself: the farthest of all units (Jackal 70). |

`waterFactor` is new for every kind. Add it to `light`, `heavy` and `salvage` too with the default 1, so the router has one rule for all (limit: more than 0; explanation "times the water speed cap; 1 = as the ground allows").

## Sim changes

1. **Kind entry** in `src/sim/kinds.js`: `buggy: { class: 'vehicle', gun: 'mg', buyAt: 'hq', code: 4, engine: 'light', shot: 'mg' }`. Add RULES, limits, EXPLAIN and `UNIT_NAMES.buggy = 'Hare'` (proposal).
2. **Water flag on the grid.** `src/world/navgrid.js` `buildNavGrid`: add `nav.water = new Uint8Array(cells)`, set to 1 in the water loop where it caps the speed (`b.muddy || samples.ground[o] < 0`). Keep `nav.speed` as the capped speed, so other kinds do not change at all.
3. **Driving.** `src/sim/drive.js` `stepDrive` (line ~305): `ground = speedAt(nav, x, z) * speedFactor * uphillAt(nav, tank)`. When the cell is water, multiply by `RULES[kind].waterFactor`. The cap is the water's, so the buggy is faster in water but never faster than its own dry-ground speed over the same ground type: use `min(dryCellSpeed, cappedSpeed * waterFactor)`. That needs the uncapped ground speed, so keep it as `nav.dry = Float32Array` in `buildNavGrid` (the speed before the water cap), filled only for water cells.
4. **Routing.** `src/sim/navpath.js` `findNavPath(nav, from, to, k)` and `segmentTime(nav, a, b, k)` take `uphillK` today. Change the last parameter to a small profile `{uphillK, waterFactor}` (built once per kind, `routeProfile(kind)` in drive.js), and apply the same water rule to the step cost. Without this the router keeps steering the buggy around ponds it would cross quickly. The router's cost is `cell / nav.speed` with no kind speed factor (checked: `findNavPath` in navpath.js), and with `min(dry, capped x waterFactor)` a water cell never costs less than its dry ground, so the 9 m/s estimate stays admissible. Do not change the heuristic.
5. **Uphill.** Nothing new: `uphillK` 0.9 goes through `uphillFactor` as for every kind.
6. **Dodge.** `RULES.dodgeSpeed` is 9.1 (the Jackal's top speed). The buggy reaches full dodge (a 35 % lower hit chance) at most speeds. That is intended: a moving scout is hard to hit, a parked one dies.
7. **Spawn spot, bay exit, repair door:** work by `bodyRadius`, no change.
8. **Determinism:** no new rng draws.

## Protocol

No new fields: the buggy is a tank tuple with kind `'buggy'`. `parseClientMessage` accepts `{type: 'buy', kind: 'buggy'}` through the kind table (story 08).

## Rendering

- **Model:** add `tank_buggy` to `tools/blender/kit/tanks.py` (near and `_far`, the usual nodes `hull > turret > gun`; `turret` is the gun ring, `gun` the MG). Parts: `_part 0` body, `1` tyres, `2` gun ring, `3` gun, `4` cage and racks (fittings colour), `6` pennant (accent). Budget: near about 1,500 triangles, far about 300. Render `assets/ui/tank_buggy.png` (160 px, three-quarter view) like the others. Re-run `node tools/write_sizes.mjs` after export.
- `tests/tanks_kit.test.js`: add the buggy's muzzle check against `RULES.buggy.muzzleForward/muzzleHeight`.
- **Pose wobble (view only):** `src/render/tank_pose.js`: a small pitch and roll noise scaled by speed and ground roughness (seeded by tank id and odometer, so it is the same every frame for the same state). Picture only; the sim pose does not change.
- **Tracks:** `src/render/wear_stamp.js`: for kind `buggy`, two narrow tyre lines (0.25 m wide, 1.5 m apart) instead of track bands. A lighter wear amount.
- **Spray:** `src/render/spray_view.js`: the spray fan scales with speed, so the buggy's spray is bigger without a special case. Check that and cap it.
- **Shots:** `src/render/combat_view.js`: the `mg` shot draws a three-tracer burst (0.06 s apart, view only) and a small muzzle flash; a hit gives sparks, not a fireball; a miss a puff of dust (no crater decal below `crater` 0.3; use the existing threshold or add one).
- **Wreck:** the burnt model as for every wreck (tank_view.js handles it by kind).

## Audio

- **New `shot_mg`:** a short burst, three rounds (about 0.25 s). Add it to `tools/audio/sounds.json` with two or three freesound CC0 candidates (search terms: "machine gun burst short", "rifle burst"), loudness as the shots category (-19 LUFS), and pick on the `?sounds` board. Story 02 reuses it for the marines.
- **Engine:** reuse `engine_idle_light` and `engine_drive_light` with the rate range shifted up (`src/audio/soundscape.js`: a per-kind rate multiplier, about 1.25 for the buggy; its top speed for the rate curve is 12 m/s). No new engine loop.
- **Hits on a buggy:** `hit_armour` as for every unit.
- Budget: one short sound, about 20 KB. Fits the 3 MB budget.

## Bot behaviour

In `src/sim/bot.js`:

- **Buying:** one buggy right after the first salvage tank (or first, if the enemy rushes: the existing rush rule buys a light, keep that). At most `BUGGY_MAX = 2` alive. Replace a dead one after 60 s.
- **Scouting role:** a new role `'scout'` in the bot's memory. A scout gets move orders to a short list of watch points: the scrapyard edge, the middle of the road between the bases, and a point 70 m in front of the enemy HQ (outside the Hornet's 35 m). It holds each for 15 s and moves on. While it holds, its vision feeds the bot's fog-aware decisions (the bot already reads `seesTank` for its side).
- **Retreat:** a scout that is hit, or sees an enemy gun unit within 40 m, drives back to the next watch point nearer home. It never joins the strike group and never attacks the HQ.
- **Spotting for artillery (after story 01):** the bot keeps one scout near the target its HIMARS is firing at.
- **Countering a buggy:** no special rule. The existing focus fire already prefers the lowest health share, and buggies die fast. Keep it.

## Fog / vision

- `RULES.vision.buggy` 85, through `radiusOf` in `src/sim/vision.js`. On feat/polish (t47) vision is blocked by hills from an eye `EYE_TANK` (3 m) above the ground. The buggy uses the same eye height (default). An open question asks if it should see from higher (a mast).
- Like every unit, an enemy buggy is visible only inside the other side's vision.

## Salvage

The buggy leaves a wreck like every vehicle. Towable. Value: `cost.buggy x ownShare / enemyShare` = 21 own / 15 enemy. `RULES.scrapRadius` is not involved; its body radius is `buggy.bodyRadius`.

## Repair

At the HQ's repair door, manually (story 07). It is small, so a repair is quick: 50 hp at 5 hp/s is at most 10 s.

## Damage visuals

The same smoke shares (`RULES.damageSmoke`). Drawn smaller (scale the smoke emitter by `bodyRadius`, check `tank_view.js`/`combat_view.js`: if it already scales, nothing to do). The kill blast is the small one (scaled by body radius, as soot already is: `RULES.soot.factor x bodyRadius`).

## Game log / dashboard

Nothing new by hand: `bought.buggy` and `lost.buggy` appear through `stats.boughtBy/lostBy` (story 08). The dashboard shows a Hare column.

## Tests

- `tests/kinds.test.js` green with `buggy` (story 08 checklist).
- `tests/standing_water.test.js`: a buggy crosses a standing-water strip at `min(dry, 2 * 2.2) * 1.7` m/s; a light tank at the old speed (unchanged).
- `tests/slopes.test.js`: on a 20 % grade the buggy keeps 82 % of its speed.
- Router: on a test level with a pond between two points, the buggy's route goes through the pond and the light tank's goes around (when around is quicker for it). The light's route is identical to before (regression check for every existing kind).
- `tests/balance.test.js`: add buggy-vs-light runs. Expect the light to win about 90 % of 1-v-1 fights and two buggies to lose to one light.
- `tests/bot.test.js`: the bot buys a buggy after its salvage tank, and the scout never gets an attack order on the HQ.
- Protocol: buy `'buggy'` accepted; tank tuple round-trips kind `'buggy'`.

## Acceptance criteria

- [ ] A Hare button at the HQ, price 60, builds in 5 s and drives out.
- [ ] On grass it is visibly the fastest unit; in island_03's standing water it does about 7.5 m/s; up the Tableland slope it keeps most of its speed.
- [ ] Its routes cross ponds where that is quicker; other kinds' routes are unchanged.
- [ ] One Bison hit kills it; its burst does about 8 damage a second.
- [ ] It sees 85 m (hills still block, t47).
- [ ] Its burst sounds as `shot_mg`; its engine is a higher light engine.
- [ ] Wreck towable, worth 21 / 15; repair works.
- [ ] The bot scouts with it and pulls it back when hit.
- [ ] README: the buggy in "Tanks, sides and bases", Money and buying prices, Fog of war radii.

## Dependencies

08.

## Out of scope

- Carrying infantry, smoke screens, or a vision mast toggle.
- A per-kind eye height (see the open question).

## Open questions

1. **Name:** "Hare" (proposal; alternatives Ferret, Fox). The owner picks.
2. **Gun vs infantry:** the MG should be strong against the marines (story 02). Default: it uses the marines' normal damage (no bonus). Should light guns get a bonus against infantry? Default no.
3. **One-shot by a Bison:** hp 50 means one heavy hit kills it. Owner said "snel kapot". Is a one-shot fine, or should it be 60 (two hits)? Default 50.
4. **Higher eye:** should the scout see over small hills (eye 4 m instead of 3)? Default: no, same eye as the tanks.
5. **Water for others:** should the Jackal (wheeled) also get a water factor above 1? Default: 1 for all three existing kinds (no change).
