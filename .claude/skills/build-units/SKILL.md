---
name: build-units
description: Use when adding a unit, building or power part to Team Tanky, finishing or replacing the model of one, giving one a new level of detail, or reviewing whether a unit or building is complete, rightly named and good enough to go live.
---

# Build units and buildings

This skill says **what must be there and how good it must be**. How to model is in the skill `model-units`: load it too before you touch a model. Where each deliverable lives, and what is derived and needs nothing, is in [reference.md](reference.md).

The checker knows the files and the places in the code. Run it first, to get your to-do list, and last, for your report:

```
node tools/check_unit.mjs <id>        # id = the folder name; exit 1 while something is missing
```

It cannot see looks, speed or the wire. Those are the table at the end.

## Order of work

Stop at every **owner** line and wait for the answer. Show a picture, not a description.

1. Issue, worktree, `node tools/check_unit.mjs <id>`.
2. Design page in the wiki (`Spec-<date>-<name>-design`): role, numbers, states, moving parts, what the computer does with it, the triangle limit per level. **Owner approves.**
3. Block-out in Sculta, beside a Bison for size. **Owner approves the shape.**
4. Near model (lod1) with its mask, then rules, screens and sound on it.
5. Medium (lod2) and far (lod3), made from the near model.
6. The sheet (below) and one realistic render. **Owner approves the finished look.**
7. Hub model (lod0), made from the approved near model. **Owner approves one render.** It may be an issue of its own; name that issue in your report.
8. Checker, the table, the wiki pages.

## Four levels, always

Every unit, building and power part gets all four (owner, 17 December 2026).

| Level | Seen | Triangles | Mask |
|---|---|---|---|
| `lod0` hub | screens before a match, about 800 px wide, turning | about 16 000 | its own, 1024 px |
| `lod1` near | up to 80 m from the camera | unit 2500 to 5000, building 5000 to 8000 | its own: 512 px, large building 1024 px |
| `lod2` medium | 80 to 140 m | about 40 % of near | lod1's |
| `lod3` far | from 140 m | at most 900 (large building 1000) | lod1's |

The distances are for a phone; `lod3DistancesFor` in `src/render/props_layout.js` scales them to other screens. An older model without an lod3 uses its lod2 as the far model: its issue renames that to lod3 and makes a new medium one. The limits in the design page win over this table.

An lod3 is loaded only when it is declared in **both** `LOD3` in `src/render/model_files.js` and `LOD3` in `tools/blender/kit/model_files.py`. Add the files and both lines in one commit.

All levels have the same origin, pivots and outer box, and every node the renderer asks for. A small moving part (a door) may be missing from lod2 or lod3 only where nobody can see that; the body then shows it closed.

## Names

- **Id = the role, not the name on the screen.** The Mantis is `airdefence`, as the Beetle is `mortar`. The display name goes only in `src/ui/names.js`.
- **Unit:** one lowercase word, the same for the kind in `kinds.js`, the folder, the files and `RULES.<id>`. The Blender kit calls it `tank_<id>`.
- **Building:** the kind is camelCase (`tankWorks`), the folder snake_case (`tank_works`); `STRUCTURE_MODEL` in `src/render/model_files.js` links them. One word is the same in both (`plant`).
- An id is used once over units and buildings together, and is not a key that `RULES` already has.
- **Files:** `assets/models/{units,buildings}/<id>/<id>_lod<0-3>.glb`, `<id>_lod0_mask.png`, `<id>_lod1_mask.png`; `assets/ui/{units,buildings}/<id>.png`. Ask `model_files.js` or `model_files.py` for a path.
- **Nodes:** unit `hull` > `turret` > `gun` > `muzzle`; building `base`, `lvl2`, `head`, `door_build`, `door_repair`. A new moving part gets a plain snake_case name that says what it is (`crane_bridge`), equal in every level.
- **Sculta:** `tools/sculta/{units,buildings}/<id>/`, with the id and never the display name.
- **Branch:** `feat/tNN-<name>`. **Sheets:** `shots/sheets/` (not committed).

## The quality bar

Judge each level at the size it is seen, never enlarged.

- **Outline.** At 130 and 200 m view width on the phone you can name the unit with the interface hidden, on grass and on sand, next to the units most like it. If not, change the big shapes: proportion, height, gun, what stands on the back. Colour does not repair an outline.
- **No jump.** Between two levels nothing appears, disappears, moves or changes colour.
- **Colour.** Realistic, fairly generic army or industry colours with wear: dirt low down, worn edges. Not a toy.
- **The player's colour** is `_PART` 6: a few small painted accents (a band, a hatch edge, a hook) in every match level, never a panel. A building also has a flag in that colour. The sticker on the flag is drawn by the renderer (#245).
- **Detail in the mask.** Geometry only for what changes the outline or casts a shadow you can see.
- **Moving parts** have their pivot on the real hinge or axle, and pass through nothing over their whole travel. Anything that folds out has a closed, a half-way and an open picture.
- **States.** Every one that applies has its own look: damaged, wreck or ruin, being built, upgraded, without power, deployed, remembered under the fog. Say "does not apply" for the others.

## The sheet

```
PORT=8254 node server/main.js & pid=$!
PORT=8254 node tools/unit_sheet.mjs <kind> --beside <the two or three most alike>
PORT=8254 node tools/unit_sheet.mjs <kind> --widths 88,98,157,168 --out shots/jumps
kill $pid
```

`<kind>` is the name in the sim (`gunTurret`, not `turret_gun`). The first command writes six phone pictures: view widths 50, 130 and 200 m show near, medium and far, on grass and on sand, with both sides and the wreck of a unit. The second takes a picture just before and just after each change of level. **Read every picture.** The HQ, and the states other than the wreck, you photograph yourself with `tools/screenshot.mjs`.

The owner gets: the six pictures, one realistic render of the near model, and the states that apply.

## Speed

Measure before and after, with the same command, on the phone preset: 10, 25, 50 and 100 of the unit in a fight.

```
PORT=8254 TIMEOUT=240000 node tools/screenshot.mjs "sandbox&debug&preset=medium&level=valley_01&view=210,140,130" perf.png 852,393 --phone \
  --eval "$(sed "s/i % 3 === 2 ? 'heavy' : 'light'/'<kind>'/" tools/perf_units_page.js)"
```

For a new unit, "before" is the same run with `'heavy'`. Compare `triangles`, `calls` and `renderGpuMs` at 50. More draw calls than the Bison needs a reason. The script spawns units only: for a building, compare the calls and triangles that the sheet prints. A laptop says nothing certain about a phone, so say what you measured on.

## Traps the checker does not see

- **State that must reach the other player** (deployed, folding, loaded): `src/net/protocol.js` **and** `src/net/interp.js`. Look at it online, not only in the sandbox.
- **Protocol number:** only when the wire changes. `git fetch`, then one higher than `PROTOCOL_VERSION` on `origin/main`, not on your branch or in a text; `tests/protocol_version.test.js` names it too.
- **A building without a gun is drawn as a Workshop**, with its scaffold and rocket rack, until `make()` in `src/render/structure_view.js` has a branch for it.
- **Only `base`, `lvl2` and `head` cast a building's shadow.** Another tall node must be added there.
- **After any asset change:** `node tools/write_sizes.mjs`.

## Last step: the report

Paste the checker's output, with the issue number behind every gap that stays open. Then this table, every cell filled; "not checked" is an answer, an empty cell is not.

| | lod0 | lod1 | lod2 | lod3 |
|---|---|---|---|---|
| File, triangles / limit | | | | |
| Recognised at its size (grass / sand) | hub render | 50 m | 130 m | 200 m |
| No jump to the next level | n/a | | | n/a |
| Wreck or ruin, remembered, shadow | n/a | | | |
| Player's colour visible | | | | |

Below it: triangles, calls and ms at 50 units, before and after; the states that apply, each with a picture; what the owner approved and where; the wiki pages you changed.
