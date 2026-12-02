# Island 01 Level Design Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild island 01 as a designed level: three routes, a 26 m central Tableland, two 12 m home plateaus, a gorge with the Old Bridge, a stream with the Ford, Mire Valley, two woods with woodcutter's camps, trees kept by family, and marked sites for gameplay that is still being designed.

**Architecture:**
- **Task 1** adds the new landforms and the `"sites"` level field.
- **Task 2** adds two kit pieces: the signal tower ruin and the old bridge.
- **Task 3** rewrites `levels/island_01/build.py` on top of both.

Tasks 1 and 2 are independent and can run in parallel; Task 3 needs both.

**Tech Stack:**
- Blender 4.x Python scripts with numpy (`tools/blender/`).
- Three.js r160 from `vendor/`, ES modules, no build step.
- Node test runner (`npm test`).

**Spec:** `docs/superpowers/specs/2026-12-02-island-01-level-design.md`. Visual proposal: https://claude.ai/artifact/UAFeLKK5AM8sanCjjg8KYa (private). Parent world spec: `docs/superpowers/specs/2026-12-01-hand-built-world-design.md`.

## Global Constraints

- Three.js r160 from `vendor/three.module.js`; no build step; `package.json` keeps only `"type": "module"`, `"private": true` and the test script.
- 1 unit = 1 metre, Y up. Camera: 30° vertical field of view, tilted 50° down, looking along -Z, never rotates; default view 130 m wide.
- `src/sim/` and `src/world/` never import Three.js and never touch `window` or `document`.
- All randomness is seeded. Blender scripts use fixed seeds, and running a script twice gives byte-identical files.
- Sun direction `normalize(0.62, 0.40, -0.67)` comes from `level.json`.
- Props are never baked into the ground.
- Phase 1 target: about 60 fps in Chrome on the owner's Mac at 1600 × 900 and at full screen. Costs go in `docs/cost-log.md`.
- Everything on disk is English. Commit by explicit path. End commit messages with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never push.
- `NAV_CELL` 2 m, `TANK_RADIUS` 1.9 m, `MAX_SLOPE_TAN` 0.95 (smoothed over 4 m).
- Paths are graded at 16% or less, and grading fails loudly.
- Trees and rock formations block; bushes, stones, tufts and rubble do not.
- Visual acceptance: shots next to the board crop (`tools/compare.py`), graded held / near / not held. No visible grid; no straight lines or 120° corners in relief, ground or coast.

## Review Focus

1. **The bridge.** A tank crosses the gorge on the Old Bridge deck and nowhere else on the north route. It never falls into the gorge or gets stuck at the bridge ends. Task 3's route test drives the north route over the bridge.
2. **Ramps.** A plateau ramp that would be steeper than `MAX_SLOPE_TAN`, or a path steeper than 16%, fails the build with a message naming the ramp. It is never silently undrivable. Task 1 adds a failing-ramp self-test.
3. **Tall cliffs and the sun bake.** The sun-clear height in `bake.png` B (0–25.5 m) must not clip beside 20 m+ cliffs, which would make props there sunlit inside a cliff shadow. Task 1 checks the maximum written value and changes the step if it clips.
4. **Hidden ground behind plateaus.** With the camera tilted 50° down, a 26 m wall hides about 22 m of ground behind it. Bases, sites and route junctions must not sit in that hidden strip. Task 3 tests that every site and base is visible from the camera direction.
5. **Fairness drift.** Hand edits to one side drift from the half-turn twin. Task 3 tests that each base's distance to the Tableland ramps matches within 5%, and that every twin pair mirrors about (558, 298) within 25 m.

---

### Task 1: Plateaus, gorge, stream and ford landforms; `"sites"` in the level format

**Files:**
- Modify: `tools/blender/kit/landforms.py` (new `plateau`, `gorge`, `stream`)
- Modify: `tools/blender/level_lib.py` (`site()`, `"sites"` export, sun-clear check)
- Modify: `src/world/level.js` (validate and load `sites`)
- Modify: `levels/kit_showcase/build.py` (one small plateau with a ramp, a short gorge, a stream with a ford, one site of each kind) and its exported files
- Test: `tests/level.test.js`, `tests/kit_showcase.test.js` (or the showcase's existing test file), `tools/blender/path_selftest.py` (extend, or add `landform_selftest.py`)

**Interfaces:**
- Produces, in `landforms.py`:
  - `plateau(level, outline, height, ramps, edge="cliff", seed=0)`
    - `outline` is a closed list of (x, z) points.
    - `height` is the top height in metres above the surroundings.
    - `ramps` is a list of `((x0, z0), (x1, z1), width)`, from the foot to the top.
    - `edge` is `"cliff"` (rock walls via `cliff_wall`) or `"bank"` (a steep earth bank, painted earth/rock).
    - The top is flattish with gentle noise of 1 m at most. The ramp cuts stay at or below `MAX_SLOPE_TAN` and are painted earth.
    - Returns `{"top": mask, "ramps": [polyline, ...]}`, so paths can follow the ramps.
  - `gorge(level, points, depth, width, seed=0)`: cuts a steep-sided ravine along the polyline, rocky walls, a stream at the bottom.
  - `stream(level, points, width=4.0, seed=0, fords=())`: a shallow channel below the water level, so it is no-go for navigation, except at each ford (x, z, width). A ford is a stony crossing just above the water level, painted `sand_wet`/`mud`, with a few `stone_*` props, and drivable at mud speed.
- Produces, in `level_lib.py`:
  - `site(level, kind, x, z, r)` with `kind` in `{"build_pad", "capture", "resource"}`.
  - It flattens the ground to slope ≤ 0.1 within `r`, keeps props out of `r`, and records the site.
  - The export writes `"sites": [{"kind", "x", "z", "r"}, ...]` to `level.json`, sorted by kind, then x, then z.
- Produces, in `src/world/level.js`:
  - `level.sites`: an array of `{kind, x, z, r}`, empty when the field is absent.
  - Validation rejects an unknown kind, a non-finite or out-of-level x/z, and `r <= 0`.

- [ ] **Step 1: Write failing tests** in `tests/level.test.js`:
  - `sites: absent field gives an empty list`
  - `sites: a valid list loads as given`
  - `sites: rejects kind "tower"`
  - `sites: rejects r of 0`
  - `sites: rejects a site outside the level`

  Each rejection asserts that the error message names the field, e.g. `/sites\[0\]\.kind/`.
- [ ] **Step 2: Run** `npm test` and expect those five to FAIL.
- [ ] **Step 3: Implement the parsing and validation** in `src/world/level.js`, and document the field in the header comment next to `"view"`.
- [ ] **Step 4: Implement `plateau`, `gorge`, `stream` and `site`.**
  - A ramp whose graded slope exceeds `MAX_SLOPE_TAN` raises `ValueError("plateau ramp <i> at (<x>, <z>) is too steep: <tan> > 0.95")`.
- [ ] **Step 5: Self-test the failure path.** Extend the Blender self-test so a ramp of 30 m rise over 20 m run raises that error. Run: `blender -b -P tools/blender/path_selftest.py`. Expected: prints `OK`.
- [ ] **Step 6: Check the sun-clear height.**
  - After the bake, compute the largest sun-clear height before clamping.
  - If any texel exceeds 25.5 m on `kit_showcase` with a 26 m plateau, change `BAKE_CLEAR_STEP` to 0.2 m in `level_lib.py` and the matching constant in `src/world/level.js`, rebuild every level, and note it in the level format comment.
  - Otherwise, add a build-time assertion that fails loudly when clipping would occur.
- [ ] **Step 7: Showcase.**
  - Add to `levels/kit_showcase/build.py`: a 10 m plateau with one ramp and a cliff edge, a 40 m gorge, a stream with one ford, and one site of each kind.
  - Build twice and check that the hashes are identical.
  - Extend the showcase test with three checks: the ford is drivable, the stream beside it is not, and the plateau top is reachable only by its ramp. Use the nav grid, as `tests/island_01.test.js` does.
- [ ] **Step 8: Run** `npm test` and expect PASS. Take a screenshot of the showcase plateau and the gorge, and grade cliffs and banks against the board's hill banks and cliff crops.
- [ ] **Step 9: Commit**: `feat: plateau, gorge, stream and ford landforms, level sites`.

### Task 2: Signal tower ruin and old bridge kit pieces

**Files:**
- Modify: `tools/blender/kit/props.py`, or a new `tools/blender/kit/structures.py` if `props.py` would grow past what it holds now (`props.py` is about 100 KB).
- Create: `assets/models/ruin_tower.glb`, `ruin_tower_far.glb`, `bridge_old.glb`, `bridge_old_far.glb`
- Modify: the kit kind registry and colliders, wherever `hut_fisher` and `hut_woodcutter` are registered.
- Test: the existing kit test (the one that checks every kind has near/far models, colliders and part numbers).

**Interfaces:**
- Produces kind `ruin_tower`:
  - A broken square stone tower of the early 20th century, about 5 × 5 m and 9–11 m tall.
  - The top is broken off at an angle. Timber floor beams stick out, there is a doorway, and fallen stones lie at its foot.
  - Built for breaking: stones, beams and the stair as separate `_PART` numbers. It has a far LOD within 6% of the near model's silhouette.
  - Collider: one circle of about 3.2 m. It blocks.
  - Palette: the board's granite and plank colours (`#a89c86` lit stone, `#9a9690` sides, `#6e6252`–`#8a7d68` timber).
- Produces kind `bridge_old`:
  - A single-span bridge 22 m long and 6 m wide. The builder chooses stone arch or timber trestle, whichever reads better at 130 m.
  - Low parapets or rails, and weathered.
  - Its deck height and length are in the kit metadata, so Task 3 can grade the road to its ends.
  - It does not block. Its parapets are visual only; Task 3 makes the deck drivable through the height map.

- [ ] **Step 1: Write the failing test.** Extend the kit test so `ruin_tower` and `bridge_old` must exist with near and far models, part numbers (ruin) and metadata (bridge deck height and length). Run `npm test` and expect FAIL.
- [ ] **Step 2: Build both kinds** with fixed seeds. Run `blender -b -P tools/blender/kit/props.py -- --only ruin_tower` and the same with `bridge_old`. Then run each `--only` build twice and check that the hashes are identical.
- [ ] **Step 3: Visual check.**
  - Render both from the game camera at the default 130 m view.
  - Put them next to `hut_fisher` and `hut_woodcutter` (same scale and palette) and next to the board's rock and plank crops.
  - Grade each: silhouette, broken read, palette, scale.
- [ ] **Step 4: Run** `npm test` and expect PASS.
- [ ] **Step 5: Commit**: `feat: signal tower ruin and old bridge kit pieces`.

### Task 3: Island 01 rebuilt to the level design

**Files:**
- Modify: `levels/island_01/build.py` and its exported files
- Modify: `tests/island_01.test.js`
- Modify: `docs/cost-log.md` (new island_01 row)

**Interfaces:**
- Consumes:
  - from Task 1: `plateau`, `gorge`, `stream`, `site`, `level.sites`;
  - from Task 2: kinds `ruin_tower` and `bridge_old` with their deck metadata;
  - existing: `path`, `cliff_wall`, `hill`, `hill_bank`, `mud_low`, `tree_group`, `rock_outcrop`, `massif`, `bay`, `beach`, `coast_slope`, `fill_detail`, `erode`, `hut_fisher`, `hut_woodcutter`.
- Produces: the level as laid out in the spec's table.
  - The coastline is unchanged except at the gorge mouth and the stream mouth.
  - The routes:
    - **north:** bay → Pine Ridge foot → cliff road → Old Bridge → Eastwood edge → massif;
    - **centre:** bay → Bay Fields → west switchback → Tableland → east switchback → East Fields → massif;
    - **south:** bay → Westwood → Ford → Mire Valley → Massif Shoulder foot → massif.
  - Links between the routes cross Bay Fields and East Fields. The south gully links Mire Valley to the Tableland.
  - Sites:
    - three `build_pad` sites per base;
    - one `capture` site of r 12.5 at the signal tower;
    - six `resource` sites in twin pairs: one near each home plateau, one near each wood, and two at the Tableland's foot.
  - The hut and the woodcutter's huts: `hut_fisher` stays at the bay, and one `hut_woodcutter` stands in a clearing in each of Westwood and Eastwood.
  - The opening view shows at least one landmark.

- [ ] **Step 1: Write failing tests** in `tests/island_01.test.js`. Keep the existing checks (`checkLevel` is `[]`, props on ground, C4, base-to-base drive) and add:
  - **Three routes:** `three routes: north, centre and south each join the bases when the other two are closed`. Close two corridors at a time on the nav grid, using the cross-section method of the current two-routes test, and assert that the bases are still joined.
  - **The bridge:** `the north route crosses the gorge only at the Old Bridge`. Block the bridge deck's cells, then assert that the north corridor alone no longer joins the bases.
  - **Plateaus:** `plateaus stand at their heights`. Assert:
    - the Tableland's top median is between 23 and 29 m;
    - Pine Ridge and Massif Shoulder are each between 10 and 14 m;
    - the Tableland's top is reachable only through ramp cells: block the ramp corridors, and the top is cut off.
  - **Fairness:** `fair: base-to-ramp distances match within 5%`, using the nav-grid travel time from each base to the nearest Tableland ramp foot.
  - **Twins:** `twins mirror about (558, 298) within 25 m`, for Pine Ridge/Massif Shoulder, Westwood/Eastwood, Ford/Old Bridge and the resource pairs.
  - **Tree families:** `trees by family: every wood is at least 90% one family`. Group trees by connected clusters with a 12 m link distance; clusters of fewer than 8 trees are exempt.
  - **Sites:** `sites: 3 build pads per base, one capture at the tower, 6 resource sites, each flat and free of blocking props`.
  - **Visibility:** `no site or base hides behind a plateau`. For each site and base, the ray from it towards the camera (direction (0, sin 50°, cos 50°)) clears the terrain.
- [ ] **Step 2: Run** `npm test` and expect the new tests to FAIL.
- [ ] **Step 3: Rewrite `build.py`** to the spec. Woods are placed by hand, one family each. Detail comes from `fill_detail`, and `erode()` runs after the stamps.
- [ ] **Step 4: Build twice** and check that the hashes are identical. Run `npm test` and expect PASS.
- [ ] **Step 5: Visual check.** Take shots next to the board and grade each held / near / not held:
  - the opening view;
  - the overview;
  - the Tableland from the west ramp;
  - the Old Bridge;
  - the Ford;
  - Mire Valley;
  - each base;
  - a woodcutter's camp.

  Also take one `?grid` overview to show the no-go areas.
- [ ] **Step 6: Measure.** Record draw calls and ms at the opening view, at 900 m and at the overview, at 1600 × 900 and 3200 × 1800, in `docs/cost-log.md`.
- [ ] **Step 7: Commit**: `feat: island 01 rebuilt as a designed level`.
