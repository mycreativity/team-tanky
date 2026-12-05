# 16 New tanks and a base, the same for both sides

**Model:** Opus 5.5. New Blender models, the tank renderer, the side colours across the HUD, a base building with its placement, and the nav grid.

**Story:** As a player, I want two clearly different tanks and a base on each side, so that the island reads as a tank battle at a glance.

**Owner's request (5 December 2026):** "ik wil voor nu toch gewoon tanks tegen tanks houden, dus ik stap nog even af van de facties. Eerst moet de gameplay goed worden. Zelfde tanks beide kanten, maar verschillende kleuren (rood/bruin & groen/donkerblauw). Ik heb aanzichten voor de nieuwe tanks meegestuurd. 1 grotere tank met zwaar geschut, en 1 snelle tank op wielen met light weight gun. Ik wil ook een basis, zelfde voor beide kanten."

**Reference sheets** (six views each; the owner made them with Gemini):
- `art/references/tanks/heavy_tracked_sheet.jpg`: the heavy, a tracked main battle tank. It has a wedge-faced angular turret set mid-hull, a long smooth-bore gun, side skirts over seven road wheels, a rear engine deck with grilles, stowage boxes on the turret rear, and two whip antennas.
- `art/references/tanks/light_wheeled_sheet.jpg`: the light, an eight-wheeled armoured car. It has a boxy hull with a sloped nose, a small remote weapon turret with a short autocannon, a tall sensor mast, whip antennas, side stowage racks and a rear door.

Make original game models in the spirit of these sheets: their silhouette, proportions and details, in the game's existing toy-like low-poly style. They are not replicas of a real vehicle.

**Read first:**
- `docs/polish/README.md`;
- `tools/blender/kit/tanks.py` (its header is the model contract: nodes, `_PART`, sizes, near/far);
- `tools/blender/kit/props.py`;
- `tools/blender/kit/structures.py`;
- `src/render/tank_view.js`;
- `src/ui/sides.js`;
- `src/ui/moments.js`;
- `tools/capture_points.mjs` (the pattern for runtime data next to the level files);
- `src/world/level.js` and `src/world/navgrid.js`;
- `tests/tanks_kit.test.js`.

## Decisions (the controller's; starting values)

1. **Factions are paused.** Both sides drive the same two models. Every faction name leaves the game's text: "Bluejackets", "Brood", "fleet" and "mountain" in UI strings and lines. The banner names the side by its base ("west bay", "east massif") and colour. `art/BRAND.md` and the faction art stay in `art/` as they are; this task does not touch them, except that `art/BRAND.md` gets one note at the top saying factions are paused in the game (5 December 2026).
2. **The side colours.**
   - Side 0 (the bay base, which was blue) is **green / dark blue**: a dark blue-green hull paint, about `#2f4a4f`, with olive-green fittings and stowage, as in the sheets' green boxes.
   - Side 1 (the massif base) is **red / brown**: a rust red-brown paint, about `#7a3b26`, with darker brown fittings.
   - Tune both under the game's sun so they read apart at overview zoom and on a phone, and for colour-blind players: a light/dark difference as well as a hue difference.
   - `SIDE_COLOR` (rings, point marks, meters, pips, edge markers) follows: a lighter version of each paint that still reads as a thin ring on grass. One source for both.
3. **One model per kind, coloured per side at runtime.** The Blender kit builds `tank_light` and `tank_heavy`, each near + `_far`, with the node contract of today's header (hull > turret > gun > muzzle; the light's wheels sit in the hull mesh).
   - Paint parts carry a neutral paint marked by `_PART`, and the tank shader multiplies them by the side's paint colour. Fittings, tyres, tracks and metal keep their own colours.
   - Delete the four old faction GLBs and their builds. The placeholder boxes take the side colours.
4. **Sizes stay in the sim's frame.** Keep about today's footprints, so `bodyRadius`, formation slots and the muzzle offsets (`RULES.light/heavy.muzzleForward`, `muzzleHeight`) still fit. Adjust the RULES muzzle values only if the new gun tips need it, and say so in the report.
   - The light is about 5.6 m long and 3.0 m wide, with a short gun.
   - The heavy is about 7.2 m long and 3.7 m wide, with a long gun that overhangs the nose by about 1.2 m.
5. **Wheels and tracks.**
   - The light's eight wheels are its "tracks" part for mud (`_PART` 1). A wheel turning with speed is welcome if it is cheap; it is not required.
   - The heavy's tracks are `_PART` 1 as today.
6. **The base: one building, the same for both sides.**
   - A compact field headquarters with original design: a low armoured command block with a sloped roof, a radio mast, sandbag walls or concrete barriers, and a vehicle bay or apron. Its footprint is about 16 x 12 m, readable at overview zoom.
   - It is painted in the side colour by the same runtime tint (neutral concrete and earth stay neutral), and it has a flag or banner in the side colour.
   - Build it in the Blender kit as `base_hq`, near + `_far`.
7. **Where the base stands.** Levels are not rebuilt and their exported files are not changed (README constraint).
   - A Node script, `tools/base_sites.mjs`, picks per level and per side a spot behind that side's start point, away from the enemy. The spot needs flat, open, dry ground with no blocked cell under the footprint and plus 3 m around it. It must not cover a start or formation slot, and routes from the start point to every capture point must still exist.
   - The script writes `levels/<name>/base_sites.json`: `{"bases": [{"side", "x", "z", "heading"}, ...]}`. The heading faces the island centre.
   - The page and the server load it with the level through the same parser (`buildLevel`). A level without the file has no base building, so the test levels and fixtures keep working.
   - The owner may move a base by editing the JSON. A `--check` flag and a test re-run the checks.
8. **The base blocks driving.** Its footprint is marked blocked in the nav grid on load, on both page and server, so tanks drive around it and no shell hit is needed for it yet. It has no hit points: the base becomes a target in milestone 3 (HQs, money, buying). Shells that hit it stop as on any obstacle, if the sim already does that for blocked cells; otherwise leave shells as they are and say so.

## Scope

- The Blender kit: `tanks.py` builds `tank_light` and `tank_heavy`; a base builder writes `base_hq`. There are check renders in `shots/` that match the sheets' six views for each tank.
- `src/render/tank_view.js`: model names, runtime side paint, placeholder colours, and comments.
- A base view: it draws the base from `base_sites.json`, in the side paint, with the props' light model. A three.js LOD swaps near and far like the props. It casts into the cached sun map, since it never moves.
- `src/ui/sides.js` and `SIDE_COLOR` users: the new colours. `moments.js`: no faction names.
- The nav grid blocks the base footprints; bot routes still pass.
- `tools/write_sizes.mjs` is re-run; the size lists include the new files.
- README: the tanks, the base, `tools/base_sites.mjs`, and the colours.

## Acceptance criteria

- [ ] `assets/models/` has `tank_light`, `tank_heavy` and `base_hq` (near + `_far`) and no `tank_fleet_*` or `tank_mountain_*`. Near and far boxes match (`tanks_kit.test.js` updated, plus the same check for the base).
- [ ] Check renders: each tank from the sheet's six views, and the base, side by side with the sheet in the report.
- [ ] In the game, the two sides are told apart at a glance at overview zoom on a phone at 844 x 390: screenshots of a fight, the start view of both sides, and a close zoom of each tank in each colour.
- [ ] Each of island_01, island_02 and island_03 has `base_sites.json` with two bases that pass the script's checks. A Node test proves that tanks route around a base, and that no start slot is covered.
- [ ] No faction name left in `src/`, `index.html` or `style.css` (grep in the report).
- [ ] Phone frame time: no worse than today by more than 1 ms on the laptop's phone emulation at the start view. Give the triangle counts of the near and far models in the report; the far models are for 300 m and beyond.
- [ ] `npm test` passes.
