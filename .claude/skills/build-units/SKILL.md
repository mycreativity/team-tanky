---
name: build-units
description: Use when adding a unit, building or power part to Wolfram Valley, finishing or replacing the model of one, giving one a new level of detail, or reviewing whether a unit or building is complete, rightly named and good enough to go live.
---

# Build units and buildings

This skill says **what must be there and how good it must be**. How to model is in the skill `model-units`: load it too before you touch a model. Where everything lives is in [reference.md](reference.md).

Run the checker first, for your to-do list, and last, for your report. It does not know a new id until that has a row in the code or a model folder: until then `reference.md` is the list.

```
node tools/check_unit.mjs <id>        # id = the folder name; exit 1 while something is missing
```

It cannot see looks, speed or what goes over the wire.

## Order of work

Stop at every **owner** line and wait for the answer. Show pictures.

1. Read the Forgejo issue (API in AGENTS.md; not `gh`) and the design page it names; make one only if there is none. Worktree, `node tools/check_unit.mjs <id>`.
2. Design page in the wiki (`Spec-<date>-<name>-design`): role, numbers, states, moving parts, what the computer does with it, the triangle limit per level. **Owner approves.**
3. Block-out in Sculta, beside a Bison for size. **Owner approves the shape.**
4. Near model (lod1) with its mask, then rules, screens and sound on it.
5. Medium (lod2) and far (lod3), made from the near model; for a building also its ruin.
6. The sheet (below) and one realistic render. **Owner approves the finished look.**
7. Hub model (lod0), made from the approved near model. **Owner approves one render.** It may be an issue of its own; name that issue in your report.
8. The insignia of the unit (below): a unit is not finished without it.
9. Checker, the table, the wiki pages.

## Four levels, always

Every unit, building and power part gets all four (owner, 17 December 2026).

| Level | Seen | Triangles | Mask |
|---|---|---|---|
| `lod0` hub | screens before a match, about 800 px wide, turning | about 16 000 | its own, 1024 px |
| `lod1` near | up to 80 m from the camera | unit 2500 to 5000, building 5000 to 8000, turret 2700 | its own: 512 px, large building 1024 px |
| `lod2` medium | 80 to 140 m | about 40 % of near | lod1's, its own part |
| `lod3` far | from 140 m | at most 900 (large building 1000) | lod1's, its own part |

The distances are for a phone; `lod3DistancesFor` in `src/render/props_layout.js` scales them to other screens. An older model without an lod3 uses its lod2 as the far model: that shape becomes lod3 and lod2 a new medium one. Build both and bake the mask again; never rename the file, its UVs would be wrong. The limits in the design page win over this table.

An lod3 is loaded only when it is declared in **both** `LOD3` in `src/render/model_files.js` and `LOD3` in `tools/blender/kit/model_files.py`. Add the files and both lines in one commit.

All levels have the same origin, pivots and outer box, and every node the renderer asks for. A small moving part (a door) may be missing from lod2 or lod3 only where nobody can see that; the body then shows it closed.

### The ruin of a building (#255)

Every building also has a ruin model: `<id>_ruin_lod1.glb` near (also in the medium band) and `<id>_ruin_lod3.glb` far, one node `base`, with one mask of its own for both: `<id>_ruin_lod1_mask.png`, 512 px. Declare the id in `RUINS` in `src/render/model_files.js` and in `tools/blender/kit/model_files.py`; until then the game shows the standing model, burnt. The Plant and the Tank Works are the example (`tools/sculta/buildings/<id>/ruin/`, `power_buildings.py`).

- It has really collapsed: roof fallen in, walls broken at different heights, rubble in and round it, and clearly lower. One broken thing still tells what it was.
- It is not black all over: its own materials, broken and dusty, with soot where it burnt.
- Near at most 40 % of lod1's triangles; far, far fewer than lod3.
- Same footprint. What looks open to drive or shoot through is open in the rules.
- The change from building to ruin happens inside a burst of dust.

A unit has no such model: its wreck is the unit itself, burnt.

## Names

- **Id = the role, not the name on the screen.** The Mantis is `airdefence`, as the Beetle is `mortar`. The display name goes only in `src/ui/names.js`.
- **Unit:** one lowercase word, the same for the kind in `kinds.js`, the folder, the files and `RULES.<id>`. The Blender kit calls it `tank_<id>`.
- **Building:** the kind is camelCase (`tankWorks`), the folder snake_case (`tank_works`); `STRUCTURE_MODEL` in `src/render/model_files.js` links them. One word is the same in both (`plant`).
- An id is used once over units and buildings together, and is not a key that `RULES` already has.
- **Files:** `assets/models/{units,buildings}/<id>/<id>_lod<0-3>.glb`, `<id>_lod0_mask.png`, `<id>_lod1_mask.png`; `assets/ui/{units,buildings}/<id>.png`. Ask `model_files.js` or `model_files.py` for a path.
- **Nodes:** unit `hull` > `turret` > `gun` > `muzzle`; building `base`, `lvl2`, `head`, `door_build`, `door_repair`. A new moving part gets a plain snake_case name that says what it is (`crane_bridge`), equal in every level. A trailer is one more node (`trailer`) in the same model, pivot on the hitch; the rules see one body, and the wreck includes it.
- **Sculta:** `tools/sculta/{units,buildings}/<id>/`, with the id and never the display name.
- **Branch:** `feat/tNN-<name>`. **Sheets:** `shots/sheets/` (not committed).

## The quality bar

Judge each level at the size it is seen, never enlarged.

- **Outline.** At 130 and 200 m view width on the phone you can name the unit with the interface hidden, on grass and on sand, next to the units most like it. If not, change the big shapes: proportion, height, gun, what stands on the back. Colour does not repair an outline.
- **No jump.** Between two levels nothing appears, disappears, moves or changes colour.
- **Colour.** Realistic, fairly generic army or industry colours with wear: dirt low down, worn edges. Not a toy.
- **The player's colour** is `_PART` 6: a few small painted accents (a band, a hatch edge, a hook) in every match level, never a panel. A building also has a flag in that colour. The sticker on the flag is drawn by the renderer (#245).
- **The player's insignia** is drawn by the renderer: give the unit its line in `STICKERS_AT` (`src/render/tank_view.js`): one spot for both sides, at most one on top, on a flat clean panel, at most a tenth of its length (#450). `tests/insignia.test.js` checks the spot on every level of detail.
- **Detail in the mask.** Geometry only for what changes the outline or casts a shadow you can see.
- **Moving parts** have their pivot on the real hinge or axle, and pass through nothing over their whole travel. Anything that folds out has a closed, a half-way and an open picture.
- **States.** Every one that applies has its own look: damaged, wreck or ruin, being built, upgraded, without power, deployed, remembered under the fog. Say "does not apply" for the others.

## The sheet and the speed

```
PORT=8254 node server/main.js & pid=$!
PORT=8254 node tools/unit_sheet.mjs <id> --beside <the two or three units most alike>
PORT=8254 node tools/unit_sheet.mjs <id> --jumps
PORT=8254 node tools/unit_sheet.mjs <id> --crowd 50      # a unit; then the same with `heavy`, to compare
kill $pid
```

1. **The sheet:** six phone pictures in `shots/sheets/`. View widths 50 (a building 70), 130 and 200 m show the near, medium and far model, on grass and on sand, in both sides' colours, with the wreck or ruin.
2. **The jumps:** the same view with the model before and after each change of level.
3. **The crowd:** 50 units in view, with draw calls, triangles and ms per render. The ms differ by about 20 % from run to run, and a laptop proves nothing about a phone: say what you measured on. More than the Bison needs a reason.

**Read every picture.** The tool says so when the id has no lod3 declared; then you are looking at the near model at every width. The HQ, and states other than wreck and ruin, you photograph with `tools/screenshot.mjs`.

The owner gets: the six pictures, one realistic render of the near model, and the states that apply.

## The insignia of the unit

Every unit has one, earned by winning 5 battles in which it was built (#472, #486). `tests/journey_data.test.js` fails for a unit in `UNIT_KINDS` without one. What a player calls as a strike (`STRIKES`, the Vulture) is not in that list: ask in its issue.

1. **Subject:** the animal of its name joined with the one part that tells the unit from the others (the Fox: its box of six rockets). A vehicle or part is **that unit's own**: the right number of wheels, tracks or not, its turret, its launcher. Render the model in plain grey, about 400 px, as reference; the 160 px pictures of `assets/ui/units` are too small and gave a Jackal with four wheels.
2. **Draw** with the skill `generate-images`: a patch sheet, then a stencil sheet made from the chosen patches (`art/insignia/prompts/game-patch-4.txt`, `game-stencil-3.txt`, about $0.08 together). Two versions of each on one sheet give a choice. Light faces on a machine in the stencil: dark ones vanish on dark paint.
3. **Cut** with `art/insignia/game/cut_game.py` (`ORDER`, at the end), then `COUNT` in `tools/images/sticker_atlas.py`, the range in `tools/images/journey_assets.py` (`stickers`), run both, and `node tools/write_sizes.mjs`. A redrawn one gets a new file name in `art/`; the first drawing stays.
4. **At the end of `STICKERS`** in `src/journey/data/looks.js`, never in between: an app that does not know it yet shows the Anchor (`knownTo`). The number of insignia is also in `src/net/journey_protocol.js` and the tests.
5. **Look** at 30 px on dark, green, sand and white paint, on a flag, on a unit and beside the others.

The atlas holds 120; 118 are in use. The 121st needs two more rows in `STICKER_GRID` (`src/ui/logos.js`), in each half one, and moves the marks.

## Traps the checker does not see

- **State that must reach the other player** (deployed, folding, loaded): `src/net/protocol.js` **and** `src/net/interp.js`. Look at it online, not only in the sandbox.
- **Protocol number:** only when the wire changes. `git fetch`, then one higher than `PROTOCOL_VERSION` on `origin/main`, not on your branch or in a text; `tests/protocol_version.test.js` names it too.
- **A building without a gun is drawn as a Workshop**, with its scaffold and rocket rack, until `make()` in `src/render/structure_view.js` has a branch for it.
- **Only `base`, `lvl2` and `head` cast a building's shadow.** Another tall node must be added there.
- **After any asset change:** `node tools/write_sizes.mjs`.
- **Nothing for the first time in a battle** (#415): after a new unit, building or effect, `node tools/first_times.mjs` (2 min, needs the test database) must end with exit code 0; a new building or kind is covered by itself, something made lazily by a view of its own is not (that view needs a `prewarm()`). Then `node tools/first_times.mjs --webkit --cold`, the engine of the iPhone app (#417): it must end with 0 too. When it changes a texture or an index buffer while a battle runs, also `--webkit --heavy` (#418): the iPhone must not wait for its graphics chip (`src/render/gpu_update.js`).

## Last step: the report

Paste the checker's output, with the issue number behind every gap that stays open. Then this table, every cell filled; "not checked" is an answer, an empty cell is not.

| | lod0 | lod1 | lod2 | lod3 |
|---|---|---|---|---|
| File, triangles / limit | | | | |
| Recognised at its size (grass / sand) | hub render: | 50 m: | 130 m: | 200 m: |
| No jump to the next level | n/a | | | n/a |
| Wreck (unit) or ruin (building: file, triangles, height) | n/a | | | |
| Remembered under the fog, shadow | n/a | | | |
| Player's colour visible | | | | |

Below it: calls, triangles and ms of the crowd, beside the Bison's or the old model's; the states that apply, each with a picture; what the owner approved and where; the wiki pages you changed.
