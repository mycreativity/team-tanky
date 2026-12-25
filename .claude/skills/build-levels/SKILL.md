---
name: build-levels
description: Use when making a new level for Wolfram Valley, changing the layout or ground of one, checking whether a level is fair between its two sides and fast enough on phones, or putting a level live.
---

# Build a level

This skill says **what a level must be and how to prove it**. Numbers of the game, files, commands and the go-live list are in [reference.md](reference.md).

The example is `levels/valley_04` ("Dry River"; since #500 beside `valley_05`, "Three Roads", which a script cut out of `valley_01` without Blender). Read its `build.py` and issue #388 before you start.

## The owner's rules

- **Fair, but not symmetric** (#388). No mirrored or half-turned copies of land, roads, houses or rocks. Each side asks for a slightly different approach. Nothing looks staged: the land looks like land. Measuring proves that it is fair.
  - Old pages and tests ask for half-turn symmetry (Spec of 18 December, `tests/valley_01.test.js` to `tests/valley_03.test.js`, `island_03`). That is replaced.
- **Never touch an existing level.** Do not run its `build.py` and do not overwrite its exported files. A new level is a new folder, started from an earlier script.
- **Few and big things, existing models.** Nothing small that blocks. A new kind of prop costs draw calls and download.
- **Fast on phones** (AGENTS.md rule 12): at least 30 fps on the iPhone 16 and the OnePlus 7. When looks and speed clash, speed wins.
- **Nothing is live before the owner has seen it.**
- **Heavy runs only after you ask the owner:** `first_times --webkit` or `--heavy`, large duel runs, long renders. They load the laptop the owner is working on, and some open windows.

## Order of work

Stop at every **owner** line and wait for the answer. Show pictures.

1. Forgejo issue (AGENTS.md rule 1), then your own worktree `.worktrees/tNN` on `feat/tNN-<name>`.
2. Design page in the wiki (`Spec-<date>-<name>-design`): the idea, the plan from above, the routes, what each side has that the other has differently, and what you will measure. **Owner approves.**
3. A rough version in the game. Put in the issue: pictures from both sides, the plan beside its own half-turned copy (the large shapes must not fall on each other), and the first fairness numbers. **Owner approves the layout.** An early render from the game, not only a plan.
4. Finish the looks. Bake the far ground last.
5. Measure: fairness (below) and speed (below). Write both in the issue, with what you gave up on the phone presets and a before and after picture.
6. Pictures from both sides at 844 x 390, start view and widest zoom. **Owner approves the finished level.**
7. Design first for the new level picture and name (rule 13, skill `figcraft-design`), then go live (reference.md, "Going live").

## Fairness

`checkLevel` (`src/world/level_check.js`) must return `[]`. Set `field` in `level.json`: without it the check also demands water deeper than 3 m and ground 8 m higher within 40 m of the bases. That only proves the level is playable: it allows the two sides to differ by a factor of 1.25 in drive time to the middle.

The real bar is the table. It comes from the text of #388. **`tests/valley_04.test.js` is cited by the code, the wiki and #388, but it was never committed, and no tool for most of these measures is in the repo.** Write `tests/<name>.test.js` with them yourself. Start from `tests/valley_03.test.js` (frame, pads, one closed field, ways across, HQ placing) and drop its twin and half-turn tests.

| Quantity | Limit | valley_04, south / north (#388) | How |
|---|---|---|---|
| Sheltered spots on the flanks | at least 8 % of spots; sides within 10 %; each side one piece of 120 m2 or more | 442 / 446 m2 | Flank spots: x under 70 or over 140 m, z 80 to 172 m. For each, count the enemy's firing spots within 55 m that have a clear line (`src/sim/sight.js`). Sheltered: fewer than 2 in 5. |
| Drive to a flank place where two Kestrels reach the enemy HQ | within 10 % | 9.2 / 9.6 s | `findNavPath` |
| A Viper spot that sees a ford; two ways into each place for the widest unit | each side has them | yes | sight within the Viper's 70 m (a Kestrel strikes up to 120 m); then block one way and route again |
| Drive from own HQ to each crossing | within 4 % | 0.8 to 2.1 % apart | `findNavPath` |
| A way round against the village road | at most 1.2 times | not recorded | close the other crossings, then route |
| Lines of fire on the crossings | within 10 % | 8.3 % apart | sight |
| Valid building spots in range | within 10 % | not recorded | `canPlace` |
| Duels of the computer | share of side 0 within 3 points of the previous level's own; median length within 10 % | 46.7 % against 49.4 % (6,400 each); 4.96 against 4.80 min | `tools/balance.mjs --bots` (ask first) |
| A scripted fight per flank, from both sides | the two flanks together within 5 points (8 with the lookout drone) | +4.7 and +4.9 | no committed tool |

- #357 asked 45 to 55 % wins per side. #388 asked the tighter band above. Ask the owner which one holds if your level passes only the first.
- Measure what the computer does with the level: where it builds and where its Vipers stand. Look at both sides.
- The computer hardly uses flanks (#357: 79 % of unit time in the busiest 10 % of the field). A layout does not solve that.
- A level that looks right is not yet fair: the first asymmetric `valley_04` gave the south 35.9 % of the duels.

## Speed

**The key lesson: on a mid-range phone, the ground was the most expensive thing in a full fight, not the units.** Galaxy A52s, `medium`, 20 against 20 on `valley_04`: without the ground 59.8 fps (the cap is 60), without the units 29.9, without the effects 34.4, without the interface 25.9 (#497).

Props are not free. On the iPhone 16, on the much bigger `island_03`, trees and rocks looked like the largest part (a noisy estimate, 15 December 2026). That was before #210 gave phones impostors and earlier far models.

Keep two things apart:

| How the game draws the ground | What your level adds |
|---|---|
| Quality layers in `src/render/quality.js`: shadows on the ground, textures, far bake | Paint masks, far bake, props, triangles, draw calls, download, memory |
| Every level gets it for free. #497 changed only this, no level file. | You measure it, and you keep it under `valley_04`. |

So: do not add a texture or shader step for one level, keep few kinds of props (each blocking one with a middle and a far model), keep fewer than 12 trees per impostor atlas if you can, and make sure the ground needs no finer mesh. Details and budget: reference.md.

**Measure** at `medium` and `low`, 844 x 390, in the busiest fight and at the widest zoom, next to `valley_04`: frame time, draw calls, triangles, download, memory. Hide one part at a time and compare. A laptop in phone emulation is not a phone: say what you measured on. With a phone attached, use `tools/phone/`.

**Not measured:** the 20 against 20 fight on the iPhone 16 and the OnePlus 7, and #497's change on any level but `valley_04`. #424 is still open for the hangar. #444 holds iPhone 16 battle records.

## Traps

| Trap | What happens |
|---|---|
| `build_level.py -- <name>` with an existing name | It overwrites that level. The README's example names one: do not copy it as is. |
| Copying `valley_03.test.js` whole | The test forces symmetry. |
| One navigation grid for many duels | Buildings of earlier matches stay as walls: 40.3 % instead of 46.4 % (#388). Build or clone the grid per duel. |
| Reading duels by side index only | `balance.mjs` reports side 0 and 1. South's share is side 0 without `--swap` plus side 1 with `--swap`. |
| Small duel samples | 48 duels a way swing by 7 points. |
| Room behind the HQs differs | On `island_03` the computer's Workshop stood in the enemy's path for one side only: side 0 won about 70 %. The same twin rooms with another scrap layout still gave one side 62 %. The Workshop is gone: check the `PLACES` spots of the Plant and turrets on both sides. |
| The far bake with its defaults | Side 0, 0.125 m, 6x6. `valley_04` uses 0.08 m, 8x8, and both sides. |
| A level without a far bake | All tests pass; `medium` is 1.2 to 1.7 ms a frame slower (#388). |
| Changing anything after the bake | `tests/ground_far.test.js` fails: bake again. |
| `write_sizes.mjs` | Rewrites every level's `sizes.json`. Check `git diff` and stage only what belongs to you. |
| No `sizes.json` | The level is not fetched while a player waits (commit `7b5cee1a`). No test catches it. |
| Own `groundColors` in `level.json` | `tests/camo_tones.test.js` picks up every folder with `base_sites.json` and fails until you add the name to its list. |
| A new prop kind | It needs a height in `PROP_TOP` (`src/sim/sight.js`), else it blocks sight up to 4 m. |
| Trusting the README on levels | It says ground shadow mask and fewer shadow taps are off or opt-in, and that the game plays `valley_02`. The code wins. |

## Last step: the report

Every cell filled. "Not checked" is an answer, an empty cell is not.

| | South (side 0) | North (side 1) | Difference / limit |
|---|---|---|---|
| Sheltered ground, m2 | | | |
| Kestrel place, drive s | | | |
| Drive to west / middle / east crossing, s | | | |
| Lines of fire, building spots | | | |
| Duels won, median minutes | | | |

| | `valley_04` `medium` | new `medium` | `valley_04` `low` | new `low` |
|---|---|---|---|---|
| Frame ms, fight and widest zoom | | | | |
| Draw calls, triangles | | | | |
| Download, GPU memory | | | | |

Below them: what you measured on, what you gave up with pictures, what the owner approved and where, and the wiki pages you changed.
