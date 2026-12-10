# Smooth Units with Camouflage and Unit Numbers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the four unit models (near and far) with smoother, sheet-faithful shapes, then
paint them with a runtime-coloured camouflage mask, markings, wear and a unique number per unit.

**Architecture:** `tools/blender/kit/tanks.py` gets new building blocks (bevelled boxes, lofts,
round wheels, track runs) and UVs; after the shapes, the build also writes one greyscale mask
PNG per kind plus a shared digit atlas. The tank shader in `src/render/tank_view.js` samples the
mask and mixes camo tones derived from `src/ui/sides.js`; the sim gives every tank a per-side
`serial` that the view draws as its number.

**Tech Stack:** Blender 5.2.2 Python (bpy, mathutils), three.js (GLSL via `onBeforeCompile`),
Node test runner (`node --test`).

**Spec:** `docs/superpowers/specs/2026-12-09-smooth-units-design.md`

## Global Constraints

- Node tree `hull > turret > gun > muzzle`, same pivots near and far; far box within 5 % of near.
- Muzzles match `src/sim/rules.js` `muzzleForward` / `muzzleHeight` within 0.15 m.
- Sizes per SPEC in `tests/tanks_kit.test.js` (lengths, max widths unchanged).
- One material per tank; vertex colours keep the baked AO and grime; `_PART` 0..6 keep their
  meanings. No normal maps, no full-colour textures; the side colour never goes in a texture.
- Triangles near / far: heavy 4500 / 800, light 4000 / 800, salvage 4000 / 800, buggy 2500 / 500.
- Mask: one 512 × 512 PNG per kind; R camo zone (3 levels), G markings (0.5 = none), B wear,
  opaque RGB (final review: no alpha; the number plates come from TEXCOORD_1 alone, since a
  premultiplying decoder (WebKit) would wipe RGB under alpha 0). Near islands in the top 384 rows, far islands in the bottom 128.
- Shape: the reference sheet wins for shape (heavy, light); for colour roles the side paint wins.
- Deterministic build: two runs give byte-identical GLBs and PNGs.
- Docs, code, names in English.
- Run Blender as `/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/blender/kit/tanks.py -- [--only <kind>] [--no-render]` from the worktree root.
- A live Blender viewer re-imports `assets/models/tank_*.glb` on change; rebuilding the GLBs is
  enough for the owner to see a change. Do not close Blender windows.

## Review Focus

- A tank seen at overview zoom (game camera width 1100) must still read as its side at a glance:
  camo tones may not pull the two sides' paints towards each other. (Task 7 test.)
- The LOD swap at 300 m must not pop: near and far show the same camo pattern in the same place.
  (Task 6 test: per-kind sampled mask colour at matching 3D points near vs far.)
- Wrecks, the fog memory look and the fade-in dither must still work with the mask on: soot
  covers camo and number, memory greys them. (Task 8 visual check list.)
- Buildings and the HQ share `createTankMaterial`: without a mask they must look exactly as
  before. (Task 8 test: a material without mask has `uHasMask` 0.)
- Online matches: both players see the same number on the same tank, also after a reconnect
  (`full` message). (Task 9 protocol round-trip test.)

---

### Task 0: Baseline and determinism check

**Files:**
- Modify: none (only builds and renders); note results in the task report.

- [ ] **Step 1:** Run the tank build twice with `--no-render`; `shasum assets/models/tank_*.glb`
  after each. Expected: identical hashes between the two runs.
- [ ] **Step 2:** If identical: the committed GLBs were stale; commit the rebuilt ones
  (`chore: rebuild tank GLBs from the current script`). If not: find the cause; fix it only when
  it is in tanks.py, otherwise stop and report to the owner (spec point 14).
- [ ] **Step 3:** Render the check images once (without `--no-render`) and copy `shots/tanks/`
  to `shots/tanks_before/` (git-ignored) for the side-by-side reviews.

### Task 1: Toolkit blocks and UVs in the Geo

**Files:**
- Modify: `tools/blender/kit/props.py` (Geo, merge, make_object, export)
- Create: `tools/blender/kit/shapes.py` (the new blocks)
- Create: `tools/blender/kit/shapes_selftest.py`, `tests/shapes_kit.test.js`

**Interfaces:**
- Produces in props.py: `Geo.uv: list[tuple[float, float]]`, three per face, parallel to `Geo.f`
  (default `(0.0, 0.0)`); `Geo.tri(..., uv=None)` takes an optional 3-tuple of `(u, v)`;
  `merge` copies `uv`; `make_object` writes a `UVMap` layer when any uv is non-zero;
  `export(objs, path, texcoords=False)` passes `export_texcoords=texcoords`.
- Produces in shapes.py (all add to a `Geo`, return the number of triangles added):
  - `bevel_box(geo, centre, size, part, shader, bevel=0.06, rot=None)`: box with one chamfer
    ring; faces `"flat"`, chamfer faces `"soft"`.
  - `loft(geo, sections, part, shader, close_ends=True, crease=None)`: `sections` a list of
    closed rings (same vertex count, lists of `Vector`); `crease: set[int] | None` holds the
    ring-vertex indices whose lengthwise edges stay sharp (faces either side `"flat"`); faces
    between non-creased edges get `"round"`. `None` = every edge sharp.
  - `wheel(geo, centre, axis, r, width, sides, part, shader, rim=0.7, hub=0.3, bolts=0)`:
    tyre or road wheel; tread `"smooth"`, outer face flat with a recessed rim and hub; no
    inner face.
  - `track_run(geo, path, width, pitch, part, shader, links=True)`: a belt along the closed 2D
    `path` (list of `(x, z)` in the side plane) at a given `y`; with `links` the outer face
    alternates raised pads every `pitch` metres; without, a plain belt.
  - `tube(geo, a, b, r, sides, part, shader)`: smooth-normal cylinder (barrels, mast).

- [ ] **Step 1: Write the failing self-test** `shapes_selftest.py` (runs in Blender, prints one
  JSON object) and `tests/shapes_kit.test.js` that runs it via `execFileSync(BLENDER, [...])`
  and asserts:
  - `bevel_box` of size (2, 1, 1), bevel 0.06: 44 triangles; bounds exactly ±(1, 0.5, 0.5);
    every chamfer face has `nmode == "soft"`.
  - `wheel` with 18 sides, no bolts: closed tread (each tread edge shared by 2 faces), a
    sample tread corner normal within 5° of radial after `finalize`.
  - `track_run` with `links=False` vs `True` on the same path: the linked one has more
    triangles, both closed loops.
  - `Geo.uv` length equals `3 * len(Geo.f)` after every block and after `merge`.
  - Skip the Node test (with a message) when Blender is not installed.
- [ ] **Step 2:** Run `node --test tests/shapes_kit.test.js`. Expected: FAIL (module `shapes` missing).
- [ ] **Step 3:** Add `uv` to `Geo` / `merge` / `make_object` / `export` in props.py, then
  implement the blocks in `shapes.py`. Existing kits must build byte-identically (they emit no
  UVs and `export` defaults to `texcoords=False`).
- [ ] **Step 4:** Run `node --test tests/shapes_kit.test.js tests/kit.test.js tests/tanks_kit.test.js`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: shape toolkit (bevelled boxes, lofts, wheels, track runs) and UVs in the kit Geo`.

### Task 2: Heavy tank, new shape (near and far), per-kind budgets

**Files:**
- Modify: `tools/blender/kit/tanks.py` (`heavy_hull`, `heavy_turret`, `heavy_gun`, `LIMITS`, docstring)
- Modify: `tests/tanks_kit.test.js` (SPEC near/far limits)

**Interfaces:**
- Consumes: Task 1 blocks.
- Produces: `LIMITS: dict[str, tuple[int, int]]` keyed by kind; `verify` uses `LIMITS[kind]`.

- [ ] **Step 1:** Change SPEC in `tests/tanks_kit.test.js` to heavy 4500/800, light 4000/800,
  salvage 4000/800, buggy 2500/500, and add a test `tanks: <base> near has at least 1.4× the
  triangles of before` only for heavy (`near > 3000`), so the rebuild is proven to have happened.
  Run; expected: FAIL on the heavy.
- [ ] **Step 2:** Rebuild the heavy from `art/references/tanks/heavy_tracked_sheet.jpg`
  (six views): lofted hull with sloped glacis and bevelled skirt panels, seven road wheels and
  a linked track run on the visible lower run, the wedge turret as one loft with bevelled
  edges, sight and hatches as `bevel_box` / `wheel`, smooth barrel with fume extractor. Far:
  same blocks, wheels 10 sides, `track_run(links=False)`, no bolts or small fittings. Keep
  `pivots(s)`, sizes and the muzzle. Update the docstring's heavy paragraph and drop the
  "toy-like low-poly" wording.
- [ ] **Step 3:** Build `--only tank_heavy`; run `node --test tests/tanks_kit.test.js`. Expected: PASS.
- [ ] **Step 4:** Render the check images; put `shots/tanks_before/tank_heavy_view1..6.png`,
  the new ones and the sheet side by side (one PNG in `shots/tanks/review_heavy_shape.png`).
- [ ] **Step 5:** Commit `feat: heavy tank in the new shape (near and far)`.
- [ ] **Step 6: OWNER REVIEW POINT 1.** Stop. Show the side-by-side, the game-camera skirmish
  renders and point to the live Blender view. Record the owner's decisions on bevel width,
  smoothing and detail level in the task report and in the tanks.py docstring before Task 3.

### Task 3: Light tank, new shape

**Files:** Modify `tools/blender/kit/tanks.py` (`light_hull`, `light_turret`, `light_gun`, docstring).

- [ ] **Step 1:** Add a test in `tests/tanks_kit.test.js`: the light's near model has 8 wheels
  evenly spaced (read the wheel hub x positions from a `tests/helpers` GLB reader via vertices
  with `_PART` 1 clustered on one side; spacing difference ≤ 10 %). Run; expected: FAIL (today
  two pairs with a gap).
- [ ] **Step 2:** Rebuild after `light_wheeled_sheet.jpg` with Task 2's settled choices: even
  wheels (16-20 sides, far 10), V lower hull and long nose as lofts, round mast with a box
  head, the remote weapon station and stowage racks from the sheet. Turret body stays `_PART` 2
  (side paint), its side boxes `_PART` 4.
- [ ] **Step 3:** Build `--only tank_light`, run `node --test tests/tanks_kit.test.js`. Expected: PASS.
- [ ] **Step 4:** Commit `feat: light tank in the new shape (near and far)`.

### Task 4: Salvage tank, new shape

**Files:** Modify `tools/blender/kit/tanks.py` (`salvage_hull`, `salvage_crane`, `salvage_jib`).

- [ ] **Step 1:** Rebuild per the docstring description in the new style (no sheet): lofted cab
  with sloped windscreen, track runs like the heavy, winch drum as `wheel`, crane base round,
  lattice jib from `tube`. Keep the hook muzzle rule (above the hull, ahead of the ring).
- [ ] **Step 2:** Build `--only tank_salvage`, run `node --test tests/tanks_kit.test.js`. Expected: PASS.
- [ ] **Step 3:** Commit `feat: salvage tank in the new shape (near and far)`.

### Task 5: Buggy, new shape

**Files:** Modify `tools/blender/kit/tanks.py` (`buggy_hull`, `buggy_turret`, `buggy_gun`).

- [ ] **Step 1:** Rebuild in the new style within 2500 / 500: round tyres, bevelled body, smooth
  roll bar tubes.
- [ ] **Step 2:** Build `--only tank_buggy`, run `node --test tests/tanks_kit.test.js tests/buggy.test.js`. Expected: PASS.
- [ ] **Step 3:** Render all check images and the game-camera skirmish; commit
  `feat: buggy in the new shape (near and far)`.

### Task 5b: Scorpion (tank_artillery), new shape

**Files:** Modify `tools/blender/kit/tanks.py` (the artillery builders, `arty_leg`, `arty_pod`,
`LIMITS["tank_artillery"]`), `tests/tanks_kit.test.js` (SPEC artillery near 4000, far 800).

- [ ] **Step 1:** Raise the SPEC and `LIMITS` for artillery to 4000 / 800 and add the
  artillery to the "rebuilt" check (`rebuilt: 3000`). Run; expected: FAIL.
- [ ] **Step 2:** Rebuild in the new style: armoured cab as a loft with bevelled edges and a
  sloped windscreen, six round tyres (16-20 sides near, simple discs far), bed and turntable,
  launcher pod as `bevel_box` with six recessed tube mouths, bevelled leg housings and legs.
  Keep every leg node, `ARTY_LEGS`, `LEG_PIVOT_Z`, `LEG_LEN`, `LEG_Y`, `LEG_SWING`, the pod's
  pitch pivot and the muzzle at the tube mouths (the Scorpion tests in tanks_kit.test.js).
- [ ] **Step 3:** Build `--only tank_artillery`, run `node --test tests/tanks_kit.test.js`. Expected: PASS.
- [ ] **Step 4:** Commit `feat: Scorpion in the new shape (near and far)`.

### Task 6: Mask texture for the heavy (UVs, camo, markings, wear, plates)

**Files:**
- Create: `tools/blender/kit/paint_mask.py`
- Modify: `tools/blender/kit/tanks.py` (call it, export with texcoords, plates)
- Test: `tests/tanks_kit.test.js`

**Interfaces:**
- Produces in paint_mask.py:
  - `unwrap(geos: list[Geo], region: tuple[int, int, int, int], size=512) -> None`: fills
    `geo.uv` with box projections in metres (one scale for every island, so texel density is
    even), packs all islands of the given geos into `region` (x0, y0, x1, y1 in pixels).
  - `camo_zone(p: Vector, kind: str) -> int` (0, 1 or 2): a deterministic 3D pattern in the
    model's frame, painted shapes (blotches or angular per kind), scale ≈ 1-2 m.
  - `bake_mask(near: list[Geo], far: list[Geo], kind: str, path: str) -> None`: rasterises
    every UV triangle, evaluates `camo_zone`, markings, wear and the plate mask at the texel's
    3D position and writes an RGBA PNG with a pure-Python writer (zlib, no timestamps).
  - Plates: faces with `nmode == "plate"` get A = 255 and a TEXCOORD_1 running 0..3 across
    (u) and 0..1 up (v); every other corner TEXCOORD_1 = (-1, -1). `Geo.uv2` parallel to `uv`.
- Output: `assets/models/tank_heavy_mask.png`.

- [ ] **Step 1: Failing tests** in `tests/tanks_kit.test.js`:
  - `tank_heavy` near and far now have `TEXCOORD_0` and `TEXCOORD_1` (ATTRIBUTES per kind:
    heavy with, others without until Task 10).
  - `tank_heavy_mask.png` exists, 512 × 512, RGB (was RGBA; opaque since the final review); R uses exactly the values {0, 128, 255}
    (± 2 for edge filtering), at least 15 % of texels in each of the three zones on the
    painted parts.
  - Near/far match: for 50 deterministic points on the hull, the R value sampled through the
    near UVs equals the far's in ≥ 90 % (helper in `tests/helpers/glb.js`, add if missing).
  - The turret's two sides and the hull's back carry plate faces (TEXCOORD_1.x ≥ 0).
  Run; expected: FAIL.
- [ ] **Step 2:** Implement `paint_mask.py`; in tanks.py mark the heavy's plates
  (`nmode="plate"`, both turret sides, hull back), unwrap near into (0, 0, 512, 384) and far
  into (0, 384, 512, 512), bake, export with `texcoords=True` (Blender writes `UVMap` as
  TEXCOORD_0 and `UVMap2` as TEXCOORD_1).
- [ ] **Step 3:** Build `--only tank_heavy` twice; hashes of GLBs and PNG identical. Run the tests. Expected: PASS.
- [ ] **Step 4:** Commit `feat: camo, markings, wear and plate mask for the heavy`.

### Task 7: Camo tones per side

**Files:** Modify `src/ui/sides.js`, `tests/sides.test.js`.

**Interfaces:** Produces `SIDES[i].camo: [string, string]` (two `#rrggbb`, the second and third
camo tone; the first tone is `paint`).

- [ ] **Step 1: Failing test** in `tests/sides.test.js`: each side has `camo` of two hex
  colours; each camo tone's hue is within 25° of its side's paint hue; the area-weighted
  average of (paint, camo[0], camo[1]) at weights (0.5, 0.3, 0.2) keeps the existing
  luminance-ratio rule against the other side's average (≥ 1.6, side 0 darker).
- [ ] **Step 2:** Add the tones (e.g. side 0: a darker blue-green and a muted grey-green; side 1:
  a darker red-brown and a sandy ochre), tuned until the test passes.
- [ ] **Step 3:** Run `node --test tests/sides.test.js`. Expected: PASS. Commit
  `feat: camo tones per side`.

### Task 8: Shader: camo, markings, wear from the mask

**Files:**
- Modify: `src/render/tank_view.js` (`createTankMaterial`, `TANK_VERTEX_*`, `TANK_LIGHT`,
  model/texture loading for kits), the asset loader that reads `tankModelNames()`
- Test: `tests/tank_view.test.js` (create if missing, pure JS checks of the material)

**Interfaces:**
- Consumes: `SIDES[i].camo` (Task 7), `tank_<kind>_mask.png` (Task 6).
- Produces: `createTankMaterial(shared, side = 0, mask = null)`; uniforms `uMask` (texture),
  `uHasMask` (0/1), `uCamo1`, `uCamo2` (linear colours); `tankMaskNames(): string[]`
  (`tank_<kind>_mask` for kinds with a mask).

- [ ] **Step 1: Failing test:** `createTankMaterial(shared, 0)` has `uHasMask` 0 and the same
  `uPaint` as before; with a mask texture `uHasMask` 1 and `uCamo1`/`uCamo2` from
  `SIDES[0].camo`; `tankMaskNames()` includes `tank_heavy_mask`.
- [ ] **Step 2:** Implement: pass `uv` to the fragment; on painted parts mix
  `uPaint`→`uCamo1`→`uCamo2` by R (two `smoothstep`s around 0.25 and 0.75), multiply by
  `mix(0.8, 1.15, G)` for markings, lighten towards a bare-steel grey by B × 0.5; all before
  mud, soot, memory and fade, so those keep working on top. Load masks with the models
  (`THREE.TextureLoader`, `NoColorSpace`, `flipY = false`, mipmaps on) and pass them in
  `buildTank`. `base_view.js` and `structure_view.js` keep calling without a mask.
- [ ] **Step 3:** Run `node --test`. Expected: PASS.
- [ ] **Step 4: Visual check** with `tools/screenshot.mjs` at camera widths 40, 130, 300, 1100:
  live heavy of both sides, a heavy wreck, a remembered enemy heavy, a fading-in heavy.
  Expected: camo visible near, sides readable at 1100, soot covers camo, memory greys it.
- [ ] **Step 5:** Commit `feat: tank shader paints camo, markings and wear from the mask`.

### Task 9: Unique unit numbers

**Files:**
- Modify: `src/sim/drive.js` (`createTank` takes `serial`), `src/sim/match.js` (start block,
  `match.serials = [0, 0]`), `src/sim/build.js` (two `createTank` calls), `src/net/protocol.js`
  (`tankTuple` and its decoder), `src/render/tank_view.js` (uniform `uNumber`, digit atlas)
- Modify: `tools/blender/kit/paint_mask.py` (`bake_digits(path)`) → `assets/models/tank_digits.png`
- Test: `tests/match.test.js`, `tests/client.test.js` (or the protocol's test file)

**Interfaces:**
- Produces: `tank.serial: number` (1-based per side, from `match.serials[side]++` + 1, never
  reused in a match); tuple field appended at the end of `tankTuple`; uniform
  `uNumber: float` (−1 = no number, wrecks).
- Number shown: `serial` as three digits (`001`-`999`, wraps after 999 — a match never gets
  near that).

- [ ] **Step 1: Failing tests:** a new match's tanks have serials 1..n per side, unique within
  the side; a tank built later gets the next serial; `decodeSnap(encode(tank))` and the `full`
  decode return the same `serial`; old fields keep their indices.
- [ ] **Step 2:** Implement sim + protocol. Run `node --test tests/match.test.js tests/client.test.js tests/build_queue.test.js`. Expected: PASS.
- [ ] **Step 3:** `bake_digits`: a 256 × 32 single-channel PNG of ten stencil digits (own
  glyph design, pure Python, deterministic). Shader: where `uv2.x >= 0` and `uHasMask` and
  `uNumber >= 0`, pick the digit for slot `floor(uv2.x)`, sample the atlas at
  `(digit + fract(uv2.x)) / 10, uv2.y`, draw in `uFlag` (accent) at 90 % over the paint, times
  A for a clean plate edge. Set `uNumber` from `unit.serial` in `buildTank`; −1 for wrecks.
- [ ] **Step 4:** Run `node --test`. Visual check at width 40 and 130: numbers readable near,
  not distracting at 130. Commit `feat: unique unit numbers on the tanks`.
- [ ] **Step 5: OWNER REVIEW POINT 2.** Stop. Show the heavy (both sides, near/far, live,
  wreck) in screenshots and in the live Blender view (vertex colours only there). Record the
  owner's choices on camo style, marking strength and number placement before Task 10.

### Task 10: Masks for light, salvage, buggy and Scorpion; buy pictures

**Files:** Modify `tools/blender/kit/tanks.py` (plates per kind, `render_ui`),
`tests/tanks_kit.test.js` (ATTRIBUTES with TEXCOORD for all kinds).

- [ ] **Step 1:** Extend the Task 6 tests to all four kinds (attributes, mask checks, near/far
  match, plates: turret sides + hull back; light and buggy also hull sides). Run; expected:
  FAIL for light, salvage, buggy.
- [ ] **Step 2:** Mark plates, unwrap, bake masks for the three kinds with Review 2's choices.
  `render_ui`: apply the mask in Blender for the buy pictures (camo in the neutral steel
  tones, no number) via a material that reads `tank_<kind>_mask.png`.
- [ ] **Step 3:** Build all kinds twice (hashes identical), run `node --test`. Expected: PASS.
- [ ] **Step 4:** Render all check images and the game-camera skirmish; screenshots in the
  running game at widths 40, 130, 300, 1100. Commit
  `feat: camo, markings and numbers on all units; buy pictures with camo`.

### Task 11: Buildings and turrets, new shape

**Files:** Modify `tools/blender/kit/buildings.py` (workshop, `turret_gun`, `turret_rocket`),
`tools/blender/kit/base_hq.py` (base_hq), their tests (`tests/tanks_kit.test.js` base checks,
`tests/workshop.test.js` or the buildings' kit test). Use `shapes` blocks from Task 1.

- [ ] **Step 1:** Raise each building's near limit by 1.5× (workshop near 6000, lvl2 1800,
  turret 2700; base_hq near 1.5× its current limit); far limits unchanged. Add a "rebuilt"
  floor test per model (near > its old limit). Run; expected: FAIL.
- [ ] **Step 2:** Rebuild each in the new style (bevelled walls and plates, lofted turret
  heads, smooth barrels and rocket tubes, round details), keeping footprints, node names,
  pivots, barrel tips (`combat_fx BARREL`), the HQ launcher node and door/arm nodes. Far
  models in the same shapes at lower segment counts. Checkpoint per building (wip commit,
  GLB, `.blend` in `shots/blend/<model>/`).
- [ ] **Step 3:** Build, run `node --test`. Expected: PASS. Commit
  `feat: buildings and turrets in the new shape (near and far)`.

### Task 12: Masks for buildings and turrets

**Files:** Modify `buildings.py`, `base_hq.py` (unwrap + `bake_mask` from Task 6, export with
texcoords), `src/render/structure_view.js` and `src/render/base_view.js` (pass the mask to
`createTankMaterial`), tests as in Task 6.

- [ ] **Step 1:** Extend the Task 6 mask tests to `workshop`, `turret_gun`, `turret_rocket`,
  `base_hq` (attributes, mask values, near/far match). No number plates on buildings. Run; FAIL.
- [ ] **Step 2:** Unwrap, bake masks, pass them in the two views. Camo on painted parts,
  markings and wear as on the tanks.
- [ ] **Step 3:** Build twice (identical hashes), run `node --test`, screenshots in the game
  at widths 40, 130, 300. Commit `feat: camo, markings and wear on buildings and turrets`.
