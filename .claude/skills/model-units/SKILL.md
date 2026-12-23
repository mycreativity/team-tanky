---
name: model-units
description: Use when modelling, detailing or changing any 3D model for Wolfram Valley (a unit or tank, a building, a turret, a detail part, a new level of detail such as a hub LOD0), or when rendering one for the owner.
---

# Model units and buildings

The owner wants modelling in **Sculta** wherever it can be done there, because it is much faster (a part evaluates in well under a second; a kit build of a unit takes minutes). **Blender is used only where Sculta falls short.** Say which parts Sculta makes in your plan and your first message to the owner.

## The split

| Sculta (`tools/sculta/`) makes | The Blender kit (`tools/blender/kit/`) adds |
|---|---|
| All new geometry: detail parts, wheels, hatches, lamps, hooks, a whole new part of a hull | `_PART` per vertex, mask UVs and the paint mask (`paint_mask.py`) |
| One watertight part per file, at its own origin | baked occlusion (vertex colour), smoothing |
| Materials that name the face: `p<_PART>_<tone>` (e.g. `p5_steel`, `p1_rubber`, `p0_paint`) | the node tree (hull, turret, gun pivots, muzzle), number and logo plates (TEXCOORD_1) |
| | export to GLB, `verify` (triangles, box, nodes), check images, buy pictures, realistic renders |

What Sculta cannot do today, so Blender does it (move the line when Sculta can):
- write custom vertex attributes (`_PART`), a second UV set, or our mask UV layout;
- edit our existing game meshes: they are open shells (the Bison is 108 shells) and fail `--strict`; its import drops TEXCOORD_1;
- render with textures (its preview is flat colour): realistic renders are Blender Cycles.

Sculta is a tool, never a game dependency (GPL-3.0): nothing in `package.json`; it is fetched pinned by `npx -y sculta-3d@0.4.7`.

## Files and levels of detail (#197, wiki `Art-Model-Files`)

What must be there for a whole unit or building, how it is named and how good it must be: skill `build-units`. Every model gets four levels (owner, 17 December 2026).

| Level | Use | File | Mask | Budget (triangles) |
|---|---|---|---|---|
| lod0 | hub screens before a match, ~800 px wide on a phone or tablet, turning camera | `assets/models/units/<id>/<id>_lod0.glb` | `<id>_lod0_mask.png`, 1024 px | `HUB_LIMITS` in `tanks.py` (16 000 for the Bison; for a new unit, propose a limit to the owner before you set it) |
| lod1 | the match, near: on a phone up to 80 m from the camera | `<id>_lod1.glb` | `<id>_lod1_mask.png`, 512 px | `LIMITS[kind][0]` |
| lod2 | the match, medium: 80 to 140 m | `<id>_lod2.glb` | uses lod1's mask, with its own part of it | `LIMITS[kind][1]`; about 40 % of near |
| lod3 | the match, far: from 140 m | `<id>_lod3.glb` | uses lod1's mask, with its own part of it | the limit in `LOD3` of `tools/blender/kit/model_files.py`; at most 900 (large building 1000) |

- **Models made before #252 have no lod3 yet:** their lod2 is the far shape, used from 300 m (by size on screen with `?tanklod=screen`), and `LIMITS[kind][1]` is the far limit. When such a model gets its third level, that far shape becomes lod3 and lod2 is a new medium model with a higher limit. Build both with the kit and bake the mask again; never copy or rename the GLB: its UVs cover the whole far region of the mask, which lod2 and lod3 then share.
- Buildings: the same under `assets/models/buildings/<id>/`, limits in `buildings.py` / `power_buildings.py`, and a ruin model beside them (#255, see `build-units`).
- **Declaring lod3 (#238):** the game loads an lod3 only when it is declared in two places that `tests/model_files.test.js` keeps equal: `LOD3` in `src/render/model_files.js` (ids per group; the game then loads `lod1`, `lod2`, `lod3` as near, medium, far, and no request is made for a model that is not listed) and `LOD3` in `tools/blender/kit/model_files.py` (`"units/<id>"` or `"buildings/<id>"`: its triangle limit). Then `tanks.py` and `buildings.py` also write and verify `<kind>_far3` (`tank_x_far3`, `turret_gun_far3`) against that limit. The builders get `far` = 3 for it (any true `far` is the far shape until a builder checks `far == 3`); it is unwrapped into its own half of the far mask region (`paint_mask.split_far`; lod2 gets the other half) and baked into lod1's mask. Switch distances: `lod3DistancesFor` in `src/render/props_layout.js`, by size on screen (phone: 80 m and 140 m).
- Shared atlases: `assets/models/units/_shared/digits_lod0.png`, `digits_lod1.png`, `emblems.png`.
- Buy pictures: `assets/ui/units/<id>.png`, `assets/ui/buildings/<id>.png`.
- Paths come from `tools/blender/kit/model_files.py` (Python) and `src/render/model_files.js` (game). Do not build paths by hand.
- Sculta sources: `tools/sculta/units/<id>/lod0/<part>.sculta` with `<part>.glb` committed next to it.
- Ids: light Jackal, heavy Bison, salvage Mule, buggy Hare, mortar Beetle, lynx Lynx, artillery Scorpion. The kit's kind for id `heavy` is `tank_heavy`.

## Workflow

1. **Issue first** (AGENTS.md rule 1), own worktree `.worktrees/tNN`. Read the wiki pages `Art-Model-Files` and `Art-Bison-Hub-Model` (the worked example, #196): clone the wiki (URL in AGENTS.md) into your scratchpad. The owner's reference sheets are in `art/references/tanks/` (the Bison, the Jackal, the Beetle and a mini Bison; the other units have none).
2. **Learn the language:** `npx -y sculta-3d@0.4.7 spec` (topics: `--topic deform`, `curves`, `uv`, `remesh`, `scene`). Copy the style of an existing part, e.g. `tools/sculta/units/_shared/lod0/tow_hook.sculta`: a header comment with the issue, the origin, the axis it points along, and the materials.
3. **Model each part in Sculta.** Z up, metres, the part at its own origin. Look at it every time:
   `npx -y sculta-3d@0.4.7 eval --strict --scene --render <scratch>/part.png --view quad <part>.sculta` and Read the PNG.
   Then `sh tools/sculta/build.sh <part>` writes the GLB next to it (it refuses a part that fails `--strict`). Commit the `.sculta` and its `.glb` together.
   A variant gets its own descriptive file name (`tow_eye` next to `tow_hook`); never change a part that other copies still use unless all of them should change.
4. **Place the parts with the kit.** In `tanks.py`, `hub_part(g, "<part>", at, rot, scale, hide=...)` adds a copy; `HUB_TONES` maps the tone in the material name to the kit's shader. `hub_part(..., unit="<id>")` reads `tools/sculta/units/<id>/lod0/` (default `heavy`); parts more than one unit uses (headlamp, tow hook, tow eye, rear lamp, antenna) are in `tools/sculta/units/_shared/lod0/`, `unit=SHARED` (#198). Never copy a part into another unit's folder.
   The Bison's and the Jackal's hubs are the pattern: their builders take `hub=True` and the extra detail is in the `heavy_hub_*` functions; give the unit's builders the same flag.
   A new lod0 for a unit also needs: the kind in `HUB_KINDS`, its limit in `HUB_LIMITS`, `HUB_MARKS` in `paint_mask.py` if it has hub mask marks, and the hub tests in `tests/tanks_kit.test.js`.
5. **Build and check:**
   `/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/blender/kit/tanks.py -- --only tank_<id> --no-render --hub-checks --save-blend shots/blend/<id>/NN-<step>.blend`
   A run with a hub model takes about 10 minutes: run it in the background and wait for it, not in the foreground with a short timeout.
   Then `node --test tests/tanks_kit.test.js`. Look at the check images in `shots/tanks/` and the step's `.png` that `--save-blend` writes next to the `.blend`. `shots/` is git-ignored: the `.blend` files are never committed.
   If no check image frames your change (a rear fitting, the underside), render a quick close-up with `render_unit.py` (step 7) at `--samples 16 --res 50`, e.g. `--shots rear,low` or `wheels,deck,glacis`. A detail is not done until you have seen it at its level's screen size.
6. **Match files stay byte-identical** unless your issue says to change them. A Blender rebuild on this laptop changes `<id>_lod1.glb` and `_lod2.glb` by ~1e-6 anyway (they were exported with an older Blender). That is drift, not your change: prove it by building once before your edit (or on `origin/main`) and comparing the hashes with the build after it, then restore with `git checkout -- assets/models/units/<id>/<id>_lod1.glb <id>_lod2.glb` and commit only what your issue changes. The same goes for re-rendered buy pictures: never commit them by accident.
7. **Renders for the owner** with `tools/blender/render/render_unit.py` (Cycles, the game's paint, mask, plates and island_03 camo):
   - `--mode sky`: outdoor shots (hero, side, low, rear, top, game, close-ups);
   - `--mode hangar`: the unit composited into the hub's hangar photo with matched camera and shadow (the hub view). The photo is not on `main` yet (it belongs to #182): fetch it with `git show "origin/feat/t182-hub-mockups:art/hub/img/hangar.jpg" > <scratch>/hangar.jpg` and pass `--plate <scratch>/hangar.jpg`. The placement is tuned to the Bison: adjust `--at`, `--tyaw` for a much smaller or larger unit;
   - its docstring has the arguments. Output goes to the scratchpad or `shots/`, never into `assets/`.

## Owner's standing rules

- **Detail in the mask, geometry for silhouette.** Seams, bolt rows, grilles, hatch outlines, welds go in the mask's G channel (`paint_mask.py`). Model only what changes the outline or casts a shadow you can see, judged at the level's own screen size (lod0: ~800 px wide; check a close-up). At lod0, marks must be big enough to read: at least 2 texels for a line and 3 across for a bolt head in the 1024 mask (`paint_mask._hub_bolt`).
- **Build high first, then optimise for phones** without visible loss.
- **Never rebuild levels** (`levels/*/build.py`) or overwrite exported level files.
- **Show every step:** a `wip(#NN): ...` commit per step with the rebuilt GLB, a `.blend` per step in `shots/blend/<id>/NN-<step>.blend`, and the step's image shown to the owner (a Sculta quad render or a kit check image). Full Cycles renders at the end.
- Individual agents (builder, then a reviewer), not workflows.

## Common mistakes

| Mistake | Fix |
|---|---|
| Modelling a new part in Blender with the kit's shape helpers | Sculta first. The kit's helpers are for the existing lod1/lod2 models and for what Sculta cannot do. |
| Nested list comprehensions in Sculta-Pipe | Not supported: write `[..] + [..]` or two lists. |
| `inst()` copies come out without material | Put `mat(...)` on the prototype. |
| Part fails `--strict` | Fix it (overlapping boxes, booleans on lofts need care); `build.sh` keeps the old GLB and exits 1. |
| Committing lod1/lod2/lod3 GLBs after a local rebuild | Blender drift; restore them unless the issue changes the match model. |
| Expecting Y up | Sculta is Z up; its GLB is Y up and the kit turns it back. |
| Calling a mark "done" without looking at hub size | Render the close-up; thin marks vanish at lod0. |
