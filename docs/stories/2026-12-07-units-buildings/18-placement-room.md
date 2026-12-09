# 18 - More room to place a building (t69)

Owner (2026-12-08): "ik kan het bijgebouw maar op weinig plekken neerzetten? die honingraat overlay mag wel iets minder heftig ook".

## Measured before (candidate hexes within `build.radius` 100 m of the HQ, canPlace without the connectivity check)

Per side, valid spots of the ~430 candidate hexes (most of the rest are sea or cliffs round the base). Rejections overlap; `tilt` is more than 1 m of ground under the footprint, `ring` is a nav cell within 4 m of the footprint blocked by terrain alone (sea, steep, rock, pond), `trees/props` is blocked only by props (every other rule passed).

| island, side | Workshop valid | Workshop tilt > 1 m | ring: terrain | ring: trees/props only | Turret valid |
|---|---|---|---|---|---|
| island_01 W | 73 | 208 | 188 | 152 | 149 |
| island_01 E | 28 | 363 | 115 | 184 | 150 |
| island_02 W | 25 | 287 | 223 | 154 | 108 |
| island_02 E | 25 | 289 | 201 | 152 | 105 |
| island_03 W | 12 | 331 | 306 | 78 | 76 |
| island_03 E | 16 | 303 | 317 | 71 | 88 |

Door aprons and unit/wreck overlap reject nothing at the start. The Workshop (14 x 12 m) fails mostly on the 1 m tilt rule, then on the 4 m ring blocked by trees and slopes; the 4 x 4 m turret mostly on the ring.

## Changes

- `build.minGap` 4 -> 2 m (a tank is 1.9 m wide: it still drives between a building and the next obstacle).
- New `build.maxTilt` 3 m (was the constant `MAX_TILT` 1 m). The view levels a pad: the building stands on its highest ground, the model's plinth reaches 1.2 m below, and `structure_view.js` adds a packed-earth skirt down to the lowest ground under it.
- Felling trees: `propsUnder(level, footprint)` (pure) returns the blocking pines within `build.fellMargin` (4 m) of the footprint and the small props (bushes, stones, tufts) under it. At most `build.fellMax` (4) pines are felled; more (a wood), a rock, cliff, hut or ruin still refuse. Placing felled pines go into `nav.felled`; their nav cells come back in `nav.baseSpeed` (from the new `nav.bare`, the grid before the props) when no other prop, structure or wreck covers them, then `reblockWrecks` and the salvage grid follow. The page derives the same set from the structure list alone (`syncPlacementGrid(..., level)`), and `structure_view.js` hides the pines and small props through `stage.setPropHidden` (props view `setHidden`); `reset()` shows them again. No protocol change.
- Connectivity check unchanged. Both sides use the same function, so they stay equal.
- Tree cover (`combat.js` `amongTrees`) keeps its per-level cache and trees block no sight (TREES_BLOCK false); a few felled trees do not change either.
- RULES leaves `build.maxTilt`, `build.fellMax`, `build.fellMargin` in `rules.js`, `rules_limits.js`, `admin/groups.js`.
- Overlay (`grid_overlay.js`): fill 0.38/0.22 -> 0.20/0.16, edge weight 0.85 -> 0.5 and 1.0 px instead of 1.6, full strength within 12 m of the ghost (or the last tapped hex), fading to 0.35 at 50 m; before the first tap an even 0.6. Green and red stay clear.

## Measured after (valid spots, same method; connectivity check included gives the same numbers)

| island, side | Workshop before -> after | Turret before -> after |
|---|---|---|
| island_01 W | 73 -> 159 | 149 -> 234 |
| island_01 E | 28 -> 167 | 150 -> 281 |
| island_02 W | 25 -> 108 | 108 -> 205 |
| island_02 E | 25 -> 94 | 105 -> 201 |
| island_03 W | 12 -> 66 | 76 -> 142 |
| island_03 E | 16 -> 72 | 88 -> 146 |

The Workshop has 2 to 6 times more spots, the turret about twice. Side difference on island_01 shrank from 73 vs 28 to 159 vs 167.

## Acceptance

- The numbers above hold (`node` measure over `candidateHexes` + `canPlace`).
- A slope of 2 m under the Workshop is allowed, 5 m refused; a pine under the footprint is felled; a wood and a rock refuse; `fellMax` 0 turns felling off (`tests/placement_room.test.js`).
- After placing, `nav.baseSpeed` equals a grid built from the level without the felled pines plus the building; two matches felled the same set; the page's `syncPlacementGrid` gives the same set and grid (same test file).
- Screenshot (Playwright, `?sandbox&level=island_03`): the overlay is soft, strongest round the ghost; a Workshop placed among pines stands clear of them.
- `npm test` green apart from the known flakes.
