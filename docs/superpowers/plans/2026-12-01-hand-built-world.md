# Hand-Built World, Phase 1 (Beauty) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the hex-generated island with a hand-built island made by Blender scripts from a reusable kit, rendered in the browser so that every element looks like the art board, running smoothly on the owner's Mac (phase 1; phones come later).

**Architecture:** Blender Python scripts build kit parts (props as GLB, landforms as stamp functions) and level scripts that place them; a level exports plain data files (height, ground paint, baked visibility, shore distance, prop and decal lists). The game loads a level folder: pure-JS `src/world/` turns it into a navigation grid and rule data; `src/render/` draws it with Three.js (camera-following terrain grid, splat textures, decals, instanced props, sea, screen effects as switchable quality layers). The tank sim (`src/sim/game.js`, `src/sim/navpath.js`) is kept and pointed at the level.

**Tech Stack:** Three.js r160 from `vendor/` (WebGL2), ES modules with an importmap, no build step and no game dependencies; Node 26 built-in test runner; Blender 5.2 (Python + numpy) for kit, levels and bakes; system `python3` with Pillow for texture and decal preparation (developer tool only, never needed to run the game).

**Spec:** `docs/superpowers/specs/2026-12-01-hand-built-world-design.md`. Also binding: `docs/superpowers/plans/2026-12-01-visual-targets.md` (targets L1 to P5), `art/LOOK_AND_FEEL.md`, the reference board `art/boards/r2-B-gestileerd-warm_REFERENTIE.jpeg`, and the research note `docs/research/2026-12-01-how-games-solve-our-challenges.md` (techniques referred to as "research §n").

## Global Constraints

- Three.js r160 from `vendor/three.module.js`; addons from the same version in `vendor/addons/`. No build step; `package.json` keeps only `"type": "module"`, `"private": true` and the test script.
- 1 unit = 1 metre, Y up. Camera: 30° vertical field of view, tilted 50° down, looking along -Z, never rotates; default view 130 m wide.
- `src/sim/` and `src/world/` never import Three.js and never touch `window` or `document`.
- All randomness is seeded: no `Math.random()` or `Date.now()` in `src/sim/` or `src/world/`; Blender scripts use fixed seeds; running a script twice gives byte-identical files.
- Sun direction (towards the sun) `normalize(0.62, 0.40, -0.67)`, defined once per level in `level.json` and used by both the Blender bake and the renderer.
- Props are never baked into the ground (no prop shadows or prop darkening in `bake.png`).
- Permanent changes have no maximum and no expiry.
- Phase 1 target: smooth (about 60 fps) in Chrome on the owner's Mac at 1600 × 900 and at full screen. Every effect that costs real frame time is a quality layer (Task 1) and its cost goes into `docs/cost-log.md`.
- Everything on disk is English: file names, code, comments, test names, commit messages, error messages, on-screen text.
- Work on branch `feat/eiland-wereld`; never push; commit by explicit path; end commit messages with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Test server: `python3 -m http.server 8080 --bind 127.0.0.1` from the repo root. Screenshots: `tools/screenshot.sh "<query>" <out.png> [w,h]` (writes to `shots/`).
- Visual acceptance: a task that touches the look is done only when its named targets hold in a screenshot next to the board crop of the same element (`tools/compare.py`, Task 1). The controller grades held / near / not held; the owner has the last word at the three review moments (Tasks 9, 12, 16).

## Fixed values

| Name | Value | Meaning |
|---|---|---|
| `LEVEL_FORMAT` | `'team-tanky-level'` | `level.json` format string |
| `LEVEL_VERSION` | `1` | |
| Height cell | 0.5 m | `height.u16`, little-endian Uint16, metres = `min + value * step`, `step` 0.01 |
| Ground cell | 0.5 m | two RGBA PNGs, 8 channels in this order: `grass, grass_dry, earth, path, mud, sand, sand_wet, rock`; weights sum to 255 per texel |
| Bake cell | 0.5 m | `bake.png` RGBA: R sun visibility, G sky visibility, B sun-clear height in 0.1 m steps (0 to 25.5 m), A unused |
| Shore cell | 1 m | `shore.png` R: signed distance to the waterline, 128 = waterline, 1 unit = 0.5 m, positive is land |
| `NAV_CELL` | 2 m | navigation grid |
| `TANK_RADIUS` | 1.9 m | |
| `MAX_SLOPE_TAN` | 0.95 | measured on the height smoothed with a 4 m box |
| Water level | 0.3 m | ground below is water for navigation |
| `GROUND_SPEED` | path 9, earth 8, grass 7, grass_dry 7, sand 5, sand_wet 5, mud 2.5, rock 0 (blocks when weight > 127) | m/s |
| Blocking props | trees and rock formations block (`radius + TANK_RADIUS`); bushes, stones, tufts, rubble do not | |

## Files

| File | Responsibility |
|---|---|
| `src/world/png.js` | Decode 8-bit RGBA PNG bytes, with an injected inflate function (Node `zlib`, browser `DecompressionStream`) |
| `src/world/level.js` | Parse and validate `level.json`; build the in-memory `Level`; height sampling and ray picking on it |
| `src/world/navgrid.js` | Navigation grid from a `Level` (replaces the hex-based builder) |
| `src/world/level_check.js` | Playability rules for a level |
| `src/level/load_level.js` | Browser: fetch a level folder into a `Level` |
| `src/sim/game.js`, `src/sim/navpath.js` | Kept; `createGame(level, nav)` starts at `level.bases[0]` |
| `src/render/quality.js` | Quality layers from `?q=` |
| `src/ui/debug_panel.js` | `?debug` panel: fps, frame ms, draw calls, triangles, quality layers |
| `src/render/terrain_view.js` | Camera-following terrain grid, splat textures, baked visibility lighting (rewritten) |
| `src/render/textures.js` | Load ground textures and the decal atlas |
| `src/render/decals_view.js` | Decals draped on the terrain |
| `src/render/props_view.js` | Instanced props, live sun with crown normals, clear-height shading, LOD |
| `src/render/detail_view.js` | Rule-filled small detail (tufts, pebbles) near the camera |
| `src/render/water_view.js` | Sea, shallows, foam bands, sparkle |
| `src/render/effects.js` | Screen-effect quality layers (tilt-shift, contact shadows, sun glow) |
| `src/render/tank_view.js`, `src/render/wear_map.js` | Placeholder tank and permanent tracks |
| `tools/blender/kit/*.py` | Kit: props (`props.py`), landform stamps (`landforms.py`) |
| `tools/blender/level_lib.py` | Level building API (height and paint grids, stamps, placement, rule fill, erosion pass, bake, export) |
| `tools/blender/build_level.py` | Runs `levels/<name>/build.py` and exports the level folder |
| `tools/textures/prepare.py` | Make textures tileable, build the decal atlas (Pillow) |
| `tools/crops/crops.json`, `tools/compare.py` | Board crops per detail-inventory item; side-by-side comparison images |
| `levels/test_patch/`, `levels/kit_showcase/`, `levels/island_01/` | Levels (build script + exported files) |
| `docs/cost-log.md` | Measured cost per quality layer on the Mac |

## Review Focus

1. **A missing or broken level** (`?level=nope`, a truncated `height.u16`, a PNG of the wrong size, malformed JSON): a clear message on screen, never half a world. Test in Task 2 (parser) and Task 5 (page).
2. **Running a Blender script twice** must give byte-identical files; otherwise every review compares against moving targets. Test in Task 3 (and repeated in Tasks 7, 14).
3. **Props and decals on slopes, at the waterline, or overlapping stamps** must not float or sink visibly. Test in Task 8 (prop y against the height grid) and in the screenshots of Tasks 8 and 11.
4. **Garbage in `?q=` and `?debug`** (unknown layers, out-of-range levels): ignored with a console note, defaults used. Test in Task 1.
5. **The browser drops the WebGL context** (tab in the background, memory pressure): all textures are rebuilt from CPU data on `webglcontextrestored`, nothing is lost. Step in Task 5 using `WEBGL_lose_context`.

---

### Task 1: Debug panel, quality layers, crops and comparison tool

**Files:**
- Create: `src/render/quality.js`, `src/ui/debug_panel.js`, `tests/quality.test.js`, `tools/crops/crops.json`, `tools/compare.py`, `docs/cost-log.md`, `art/crops/` (output)
- Modify: `src/main.js`, `index.html`, `style.css`

**Interfaces:**
- Produces:
  - `QUALITY_LAYERS: {name: string, levels: string[], default: string}[]` with at least `shadows` (`off`, `low`, `high`), `detail` (`off`, `low`, `high`), `effects` (`off`, `on`), `textures` (`low`, `high`), `water` (`low`, `high`). Phase 1 defaults are the highest level.
  - `parseQuality(text: string | null) -> {[layer]: level}`: `?q=shadows:low,effects:off`. Unknown layers or levels are ignored (one `console.warn` each); missing layers get their default.
  - `createFpsMeter() -> {frame(ms: number), fps: number, ms: number}`: mean over the last 60 frames; a single frame above 250 ms is ignored.
  - `createDebugPanel({quality}) -> {setStats({fps, ms, drawCalls, triangles})}`: only built with `?debug`.
  - `tools/compare.py <screenshot.png> <crop-name> <out.png> [x y w h]`: places the region of the screenshot next to the named board crop at the same height.

- [ ] **Step 1: Write the failing tests** in `tests/quality.test.js`:

```js
test('quality defaults are the highest levels', () => {
  const q = parseQuality(null);
  for (const l of QUALITY_LAYERS) assert.equal(q[l.name], l.levels[l.levels.length - 1]);
});
test('quality from the address bar, garbage ignored', () => {
  const q = parseQuality('shadows:low,effects:off,bogus:1,detail:ultra,,:');
  assert.equal(q.shadows, 'low'); assert.equal(q.effects, 'off');
  assert.equal(q.detail, 'high'); assert.equal(q.bogus, undefined);
});
test('fps meter averages 60 frames and ignores a long stall', () => {
  const m = createFpsMeter();
  for (let i = 0; i < 60; i++) m.frame(16);
  m.frame(5000);
  assert.ok(Math.abs(m.ms - 16) < 1e-9); assert.ok(Math.abs(m.fps - 62.5) < 1e-9);
});
```

- [ ] **Step 2: Run** `node --test tests/quality.test.js`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `src/render/quality.js` (no Three.js import, so Node can test it) and `src/ui/debug_panel.js`; wire both into `src/main.js`: the render loop feeds the meter every frame while the panel is open and shows `renderer.info.render.calls` and `.triangles`.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Write `tools/crops/crops.json`**: one entry per item of the spec's detail inventory, `{name, box: [x, y, w, h], targets: ["L1", ...], note}`, boxes in pixels of the 2752 × 1536 reference board, at least: `pine_group`, `pine_tall`, `pine_dense_edge`, `bush_cluster`, `rock_formation_large`, `rock_formation_overgrown`, `rock_coast`, `stones_around_rock`, `mud_low`, `puddle`, `eroded_bank`, `hill_shoulder`, `path_winding`, `grass_patchwork`, `earth_patch_pebbles`, `beach_wet_edge`, `foam_lines`, `deep_water`, `haze_corner`, `tank_tracks`. Extend `tools/compare.py` to `--make-crops`, which writes every crop to `art/crops/<name>.png`. Look at every crop with the image reader and adjust boxes until each shows its element clearly.
- [ ] **Step 6: Create `docs/cost-log.md`** with a table header: layer, level, frame ms on the Mac at 1600 × 900, scene, date.
- [ ] **Step 7: Commit** `feat: debug panel, quality layers, board crops and comparison tool`.

### Task 2: Level format, parser, navigation and level check (pure JS)

**Files:**
- Create: `src/world/png.js`, `src/world/level.js`, `src/world/level_check.js`, `tests/level.test.js`, `tests/level_check.test.js`, `tests/helpers/level_fixture.js`, `tests/helpers/png_node.js`
- Modify: `src/world/navgrid.js` (new builder from a `Level`), `src/sim/game.js` (`createGame(level, nav)`), `tests/nav.test.js`, `tests/game.test.js`

**Interfaces:**
- Produces:
  - `decodePng(bytes: Uint8Array, inflate: (Uint8Array) => Promise<Uint8Array>) -> Promise<{width, height, data: Uint8Array}>`: 8-bit RGBA (colour type 6) and RGB (colour type 2, expanded to RGBA with A 255), non-interlaced, all five filter types. Anything else throws `Error('Unsupported PNG: ...')`.
  - `parseLevelJson(text) -> LevelMeta`, throwing `Error('Invalid level: <what and where>')` for: not JSON, wrong format or version, missing or non-positive sizes, cells not matching the fixed values, missing files, bases not two, base kinds not `bay` and `massif`, bases outside the level.
  - `buildLevel(meta, {height: Uint8Array /* raw u16 bytes */, groundA, groundB, bake, shore /* decoded PNGs */, props, decals}) -> Level`, throwing `Invalid level: ...` when a buffer has the wrong size.
  - `Level = {name, minX, minZ, width, depth, sun: [x,y,z], height: {cell, nx, nz, data: Float32Array}, ground: {cell, nx, nz, data: Uint8Array /* 8 per texel, GROUND order */}, bake: {cell, nx, nz, data: Uint8Array /* RGBA */}, shore: {cell, nx, nz, data: Uint8Array}, props: Prop[], decals: Decal[], bases: [{kind, x, z, startRadius}, ...]}`
  - `Prop = {id, kind, x, y, z, rot, scale, tint: [r,g,b], radius, blocks}`; `Decal = {id, kind, x, z, rot, w, d}`.
  - `GROUND = ['grass','grass_dry','earth','path','mud','sand','sand_wet','rock']`, `GROUND_SPEED` (fixed values).
  - `sampleHeight(level, x, z) -> number` (bilinear; outside: the lowest value of the grid), `sampleNormal(level, x, z)`, `raycastLevel(level, origin, dir, maxDist) -> {x,y,z} | null` (terrain or water at y = 0, whichever first).
  - `buildNavGrid(level) -> NavGrid` with the same shape and the same helpers as today (`speedAt`, `mudAt`, `regionAt`, `segmentClear`, `nearestDrivable`, `blockCircle`, `relabelRegions`, `applyObstacles(nav, props)`, `cellIndex`), cells per the fixed values; `buildNavGrid` already applies `level.props` as obstacles.
  - `checkLevel(level, nav) -> string[]` (names of broken rules): `bases` (each base's start area within `startRadius` is drivable with no blocking prop), `connected`, `two-routes` (block every cell within 6 m of the fastest base-to-base route outside both start areas; a route must remain), `fair` (travel time from each base to the drivable point nearest the midpoint of the two bases differs by at most a factor 1.25), `bay` (water deeper than 3 m within 40 m of the bay base), `massif` (ground at least 8 m above the massif base within 40 m of it).
  - `createGame(level, nav)` starts at `level.bases[0]`, facing +X; everything else in `game.js` is unchanged.
- Consumes: `findNavPath` (unchanged).

- [ ] **Step 1: Write `tests/helpers/level_fixture.js`**: `fixtureLevel(opts)` builds an in-memory `Level` without files: a 400 × 200 m island of grass at 1.5 m on -6 m sea, with options to add a hill (Gaussian, height h, radius r), a mud patch, a rock patch, a cliff (step of 10 m), a sea channel, props and the two bases (bay base next to a deep pocket of sea, massif base next to a 12 m rise). `tests/helpers/png_node.js`: `inflateNode = (b) => Promise.resolve(zlib.inflateSync(b))` and a tiny PNG writer (zlib `deflateSync`, filter 0) for tests.
- [ ] **Step 2: Write the failing tests** (`tests/level.test.js`, `tests/level_check.test.js`); key cases:

```js
test('PNG round trip, RGB and RGBA, all filters', async () => { /* write with each filter type via the helper, decode, deepEqual */ });
test('broken level files give a clear error', () => {
  for (const bad of ['nope', '{}', JSON.stringify({ ...goodMeta, version: 2 }), JSON.stringify({ ...goodMeta, bases: [goodMeta.bases[0]] }),
                     JSON.stringify({ ...goodMeta, height: { ...goodMeta.height, cell: 1 } })])
    assert.throws(() => parseLevelJson(bad), /^Error: Invalid level: /);
  assert.throws(() => buildLevel(parseLevelJson(JSON.stringify(goodMeta)), { ...goodBuffers, height: new Uint8Array(10) }), /^Error: Invalid level: /);
});
test('height sampling and picking', () => { /* centre of hill = 1.5 + h; ray from above hits it; ray up is null; ray over sea hits y = 0 */ });
test('navigation follows the ground', () => { /* path > earth > grass > sand > mud on painted strips; rock and water and the cliff are blocked; a 1 in 3 slope is open */ });
test('trees and rock formations block, bushes and stones do not', () => { /* props at known points; speedAt inside each radius + TANK_RADIUS */ });
test('a good fixture passes the level check', () => assert.deepEqual(checkLevel(L, buildNavGrid(L)), []));
test('the level check sees each broken rule', () => { /* a blocking prop in a start area → 'bases'; a sea channel across → 'connected'; a single 10 m bridge → 'two-routes'; mud around one base → 'fair'; no deep pocket → 'bay'; no rise → 'massif' */ });
```

  Port the existing driving tests in `tests/game.test.js` and the route tests in `tests/nav.test.js` to fixture levels with the same assertions (arrive within 0.3 m, no jumps or kinks, rejections and snapping, rapid orders, tracks per half metre without a maximum, mud makes the tank dirty, bounded catch-up, the stranded-escape sweep, base-to-base route under 120 ms on a 1 km fixture).
- [ ] **Step 3: Run** `npm test`. Expected: the new tests FAIL.
- [ ] **Step 4: Implement** `png.js`, `level.js`, the new `buildNavGrid(level)` in `navgrid.js`, `level_check.js`, and `createGame(level, nav)`.
- [ ] **Step 5: Run** `npm test`. Expected: the new and ported tests PASS. (Hex-based tests and modules are removed in Task 5; until then they may stay as they are.)
- [ ] **Step 6: Commit** `feat: level format, navigation from a level and the level check`.

### Task 3: Blender level pipeline with a test patch

**Files:**
- Create: `tools/blender/level_lib.py`, `tools/blender/build_level.py`, `levels/test_patch/build.py`, exported `levels/test_patch/*`, `tests/level_files.test.js`

**Interfaces:**
- Produces (Python, `level_lib.py`):
  - `Level(name, origin, size, sun)` with numpy grids `height` (0.5 m), `ground` (0.5 m, 8 channels, float weights), and lists `props`, `decals`, `bases`.
  - Stamp API used by kit landforms (Task 7): `level.raise_(fn, x, z, radius, mode='add'|'max'|'min'|'set')` where `fn(dx, dz) -> metres`; `level.paint(channel, fn, x, z, radius, mode='add'|'set')`; `level.place(kind, x, z, rot, scale, tint=None)` (y from the height grid); `level.decal(kind, x, z, rot, w, d)`; `level.base(kind, x, z, start_radius)`.
  - `level.erode()` (Task 14 fills it in; a no-op here), `level.fill_detail()` (Task 9), `level.bake()` (Task 4; here it writes R = G = 255, B = 0), `level.export(folder)` writing the files of the fixed-values table plus `level.json`, `props.json`, `decals.json`.
  - `build_level.py`: `Blender --background --factory-startup --python tools/blender/build_level.py -- <name>` runs `levels/<name>/build.py` (which defines `build(level)`) and exports into `levels/<name>/`.
- Consumes: the file format of Task 2.

- [ ] **Step 1: Write the failing test** `tests/level_files.test.js`: loads `levels/test_patch/` with `fs` + `decodePng` + `buildLevel`, asserts it parses, its sizes match `level.json`, the ground weights sum to 255 (±1) per texel, `checkLevel` returns `[]`, and every prop's `y` equals `sampleHeight` within 0.02 m.
- [ ] **Step 2: Run** `node --test tests/level_files.test.js`. Expected: FAIL (no files).
- [ ] **Step 3: Implement** `level_lib.py` and `build_level.py`; write `levels/test_patch/build.py`: a 300 × 200 m patch with one hill, one mud low, one path, sea along one side, a bay pocket and a massif rise, a few existing pine and rock models placed, two bases.
- [ ] **Step 4: Build and run:** run the build command; `node --test tests/level_files.test.js`. Expected: PASS.
- [ ] **Step 5: Determinism:** build again; `shasum -a 256 levels/test_patch/*` must equal the first run.
- [ ] **Step 6: Commit** `feat: Blender level pipeline and a test patch`.

### Task 4: Baked ground visibility

**Files:**
- Modify: `tools/blender/level_lib.py` (`bake()`), `tests/level_files.test.js`

**Interfaces:**
- Produces: `bake.png` per the fixed values (research §2):
  - R **sun visibility** 0 to 255: the soft shadow of the terrain alone towards `sun`, penumbra widening with distance to the occluder (soft angle about 3°).
  - G **sky visibility** 0 to 255: share of the sky hemisphere the point sees, from the terrain alone; darker in hollows, creases and at the foot of cliffs and banks.
  - B **sun-clear height**: metres above the ground at which the sun ray clears the terrain, in 0.1 m steps, capped at 25.5 m.
  - Computed in Blender's Python with numpy on the height grid (deterministic; the builder may use Cycles for G if its result is deterministic with a fixed seed and sample count).

- [ ] **Step 1: Extend the test:** on `test_patch`, the lee side of the hill (towards -sun) has R < 80 within 10 m of its foot and R = 255 on the sunny top; the mud low and the cliff foot have G below the open plain's G by at least 30; B is 0 on the sunny top and grows towards the hill foot in its shadow.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement `bake()`.**
- [ ] **Step 4: Run** the build twice (determinism) and the test. Expected: PASS, identical hashes.
- [ ] **Step 5: Commit** `feat: bake sun and sky visibility for the ground`.

### Task 5: The game shows a level; hex pipeline removed

**Files:**
- Create: `src/level/load_level.js`
- Rewrite: `src/render/terrain_view.js` (camera-following grid)
- Modify: `src/main.js`, `src/render/stage.js`, `index.html`, `README.md`
- Delete: `src/sim/generator.js`, `src/sim/hexmap.js`, `src/sim/hex.js`, `src/sim/pathfind.js`, `src/sim/terrain.js`, `src/world/heightfield.js`, `src/world/hexblend.js`, `src/world/groundmap.js`, `src/world/scatter.js`, `src/world/sunmask.js`, `tools/print_map.js` and their tests, after checking nothing else imports them

**Interfaces:**
- Produces:
  - `loadLevel(name) -> Promise<Level>` (fetch, `DecompressionStream('deflate')` for `decodePng`, `buildLevel`); failures throw `Error('Could not load level <name>: ...')` or the `Invalid level:` message.
  - `createTerrainView(level, renderer, quality) -> {group, uniforms, update(camera)}`: one grid that follows the camera's ground footprint, snapped to its own spacing (0.5 m near the focus, coarser further out), raised in the vertex shader from a half-float height texture; normals from the height texture in the fragment shader.
  - Ground shading (research §2): `colour = albedo * (sunColor * max(dot(N, L), 0) * min(bakedSun, liveShadow) + mix(coolShadow, sky, N.y*0.5+0.5) * bakedSky)`; the terrain does not cast into the shadow map; albedo in this task is flat colour per ground channel (textures come in Task 11).
  - URL: `?level=<name>` (default `island_01` once Task 14 exists; until then `test_patch`), `?view=` as today, `?q=`, `?debug`.
- Consumes: Tasks 1 to 4; `stage.js` haze, sky and vignette stay.

- [ ] **Step 1: Write `load_level.js`** and switch `main.js` to it; keep the camera, gestures, haze and vignette.
- [ ] **Step 2: Rewrite `terrain_view.js`** as above; delete the old chunked meshes.
- [ ] **Step 3: Remove the hex pipeline** (files above); `rtk proxy grep -rn "hexmap\|generator\|heightfield\|hexblend\|groundmap\|scatter\|sunmask" src tests tools index.html` returns nothing. Update `README.md` (URL options, how to build a level).
- [ ] **Step 4: Context loss:** on `webglcontextrestored` every texture is rebuilt from the `Level` arrays. Check in the browser console with `renderer.getContext().getExtension('WEBGL_lose_context').loseContext()` then `.restoreContext()`: the world returns unchanged.
- [ ] **Step 5: Error paths:** `?level=nope` shows `Could not load level nope: ...` and no world; a copy of `test_patch` with a truncated `height.u16` shows `Invalid level: ...`.
- [ ] **Step 6: Visual check:** screenshots `level=test_patch` (default view) and `level=test_patch&view=overview`; L1 (shadow direction and length from the bake), L2 (warm light, cool readable shadow) and R2 (lit and shadow side of the hill) hold. Note frame ms in the debug panel in `docs/cost-log.md`.
- [ ] **Step 7: Run** `npm test`. Expected: PASS.
- [ ] **Step 8: Commit** `feat: the game shows a hand-built level; hex pipeline removed`.

### Task 6: Kit props in the board's style

**Files:**
- Create: `tools/blender/kit/props.py` (replaces `tools/blender/make_props.py`, which is deleted), `assets/models/*.glb` (new set)
- Reference: `art/reference-sheets/pine_tall*.jpeg`, `pine_dense.jpeg`, `bush.jpeg`, `rock_formation*.jpeg`, `rock_coast*.jpeg`, `ground_details.jpeg`; crops from Task 1.

**Interfaces:**
- Produces GLB kinds (near + `_far` unless noted): `pine_tall_a`, `pine_tall_b`, `pine_tall_c` (tall coastal pine: bare curved trunk for about half the height, open crown of flat clumps with gaps), `pine_dense_a`, `pine_dense_b`, `pine_dense_c` (dense conifer, clumped crown low on the trunk), `bush_a`, `bush_b`, `bush_c`, `rock_tor_a`, `rock_tor_b`, `rock_tor_c` (granite piles 6 to 10 m, rounded soft-faceted boulders with dark cracks, grass caps on top), `rock_coast_a`, `rock_coast_b` (bottom below water, foam ring as a separate mesh named `foam`), `boulder_a`, `boulder_b`, `stone_a`, `stone_b`, `stone_c`; `tuft_a`, `tuft_b`, `tuft_c`, `pebbles_a`, `pebbles_b`, `rubble_a`, `rubble_b` (no far versions).
- Kept rules from step 2 (destruction): every tree has meshes `stump` and `upper` (upper's origin at the break point, hidden splintered break surfaces), float attribute `_PART` (0 trunk, 1 to 14 clumps, 15 break surface; far versions at most 4 clump numbers); rock piles carry `_PART` per boulder.
- New rules (research §4, §5): opaque clump geometry, no transparent cards; crown normals transferred from an ellipsoid around the crown; vertex colours carry only direction-free shading (darkness inside crowns and cracks, darker undersides and feet, the grass caps' colour), no baked sun side.
- Triangle limits are raised for phase 1: tree 2,500 / far 300, bush 400 / 60, rock pile 2,000 / 250, coast rock 1,200 / 150, boulder 300 / 40, stone 80 / 16, tuft 40, pebbles 120, rubble 400.

- [ ] **Step 1: Write `kit/props.py`** with the kinds above, deterministic, with a self-check that parses each exported GLB (names, `_PART`, `stump`/`upper` on trees, limits) and exits non-zero on a failure.
- [ ] **Step 2: Run it twice;** `shasum` of `assets/models/*.glb` identical.
- [ ] **Step 3: Check renders:** the script renders each kind with the game's camera angle and sun direction under neutral light (sun about 2 × sky) to `shots/props/`, plus a group render per family. Compare each with its crop via `tools/compare.py` and with the reference sheet; iterate until T1, T2, T3, T4, T6, K1, K2, K3 and "What to avoid" hold.
- [ ] **Step 4: Commit** `feat: kit props in the board's style`.

### Task 7: Kit landforms

**Files:**
- Create: `tools/blender/kit/landforms.py`, `levels/kit_showcase/build.py`, exported `levels/kit_showcase/*`
- Reference: `art/reference-sheets/hill_bank*.jpeg`, `mud_low*.jpeg`, `coast_strip.jpeg`; crops.

**Interfaces:**
- Produces Python functions, each taking `(level, x, z, rot, scale, seed)` and writing height, paint, decals and props through the Task 3 API: `hill(...)` (rounded, soft shoulders, swells), `hill_bank(...)` (hill with an eroded earth bank: steeper exposed soil and grey rock, overhanging grass, loose stones at the foot), `mud_low(...)` (lower than its surroundings, irregular edge, puddle and moss decals, wet rim), `path(level, points, width, seed)` (worn, winding, soft uneven edges), `beach(level, shoreline_points, seed)` (sand to wet sand at the waterline), `coast_slope(level, shoreline_points, seed)` (grass or rock reaching the water), `cliff(level, points, height, seed)`, `massif(level, x, z, seed)` (the mountain faction's rock massif), `bay(level, x, z, radius, seed)` (deep water pocket with a gentle shore), `tree_group(level, x, z, radius, family, seed)` (5 to 20 trees, taller in the middle, bushes and a young tree at the edge), `rock_outcrop(level, x, z, seed)` (a rock pile with stones around, grass running up).
- `levels/kit_showcase`: every landform and prop group once, laid out in a row with space between, for review.

- [ ] **Step 1: Write the landforms and the showcase build script;** build twice (identical hashes); `node --test tests/level_files.test.js` extended to load `kit_showcase` and assert props stand on the ground.
- [ ] **Step 2: Visual check** in the game (Task 5 renderer, flat colours are fine here; props become visible in Task 8): screenshot each landform at the default view width; compare with its crop; R1, R2, R3 and R4 hold in shape, and the prop lists of `tree_group` and `rock_outcrop` match T5, K4 and K5 in a top-down plot of their positions (`tools/compare.py` may draw it).
- [ ] **Step 3: Commit** `feat: kit landforms and a showcase level`.

### Task 8: Instanced props in the game

**Files:**
- Create: `src/render/props_view.js`, `src/render/detail_view.js`, `tests/props_layout.test.js`
- Modify: `src/main.js`, `src/render/stage.js` (shadow caching), `tools/blender/level_lib.py` (`fill_detail()`)

**Interfaces:**
- Produces:
  - `createPropsView(level, quality) -> Promise<{group, setHidden(id, hidden), update(camera)}>`: one `InstancedMesh` per kind and part per 128 m sector; far models beyond 300 m (no visible pop: the far model's silhouette and colour match); `_part` attribute kept (GLTFLoader lower-cases it) and a per-instance `aPartMask` float (all parts visible); live sun with the crown normals; darkening per vertex below the sun-clear height: `lit = smoothstep(H - 0.75, H + 0.75, worldY - groundY)` with `H` from the bake's B channel at the prop's position (research §2); contact darkening at the foot as a soft blob decal tied to the prop.
  - Shadow map caching (research §9): `shadow.autoUpdate = false`; the shadow map re-renders when the focus has moved more than a quarter of the shadow area, when the zoom changes by more than 20%, or when a prop changes; moving objects (the tank, Task 17) use a second small shadow map around them.
  - `fill_detail(level)` (Python): tufts at grass/earth edges and along paths, pebbles on earth and paths, loose stones near rock piles, small bushes near trees and rocks, by deterministic rules inside landforms (no 20 × 20 m area in the default view empty, target C4).
  - `createDetailView(level, quality) -> {group, update(camera)}`: draws the detail props near the camera only (within the view plus a margin), instanced.
  - A missing model file logs one `console.warn` and the rest of the world appears.
- [ ] **Step 1: Write the failing test** `tests/props_layout.test.js`: for `kit_showcase`, every prop's `y` is within 0.02 m of `sampleHeight`, ids are unique and ascending, blocking props are only trees and rock piles.
- [ ] **Step 2: Implement;** run `npm test`. Expected: PASS.
- [ ] **Step 3: Visual check** on `kit_showcase`: tree groups with long dappled shadows that merge under groups (L3), trees in a hill's shadow are dark at the trunk and lit at the crown, rocks pale warm on top and blue-grey in shade (K2), nothing floats; compare with crops `pine_group`, `rock_formation_large`, `bush_cluster`, `stones_around_rock`; zoom out and in across 300 m: no pop. Log frame ms per layer (`shadows`, `detail`) in `docs/cost-log.md`.
- [ ] **Step 4: Commit** `feat: instanced kit props with live sun and baked hill shade`.

### Task 9: ★ Review moment (a): the first kit parts — owner

- [ ] **Step 1:** Make a review page for the owner: screenshots of `kit_showcase` (each part at the default view width and close up) placed next to their board crops with `tools/compare.py`, into `shots/review_a/`. Write `docs/reviews/2026-12-review-a.md` listing per part the targets and the controller's grade.
- [ ] **Step 2: STOP.** Ask the owner to look (locally at `http://localhost:8000/?level=kit_showcase` and the comparison images) and to say per part: good, or what is off. Tasks 10 and later wait for this verdict. Feed the answers back into Tasks 6 to 8 as fix rounds before continuing.

### Task 10: Ground textures and decals prepared

**Files:**
- Create: `tools/textures/prepare.py`, `assets/textures/*.jpg`, `assets/decals/atlas.png`, `assets/decals/atlas.json`
- Source: `art/textures/source/*`, `art/decals/source/*`

**Interfaces:**
- Produces:
  - Per ground channel an albedo and a height texture, seamless, 2048 × 2048: `assets/textures/<channel>.jpg` and `<channel>_height.jpg` for the 8 channels of `GROUND`, plus `<channel>_2.jpg` variants where a source variant exists. Seamless by blending a shifted copy across the seams with a soft mask (no visible cross). `grass_dry` is cut from the top quarter of the owner's 2 × 2 dry-grass image (`art/textures/source/grass_dry.png`; if it is not there, from the top half of `art/textures/unused/grass_dry_rejected_2.jpeg`).
  - The decal atlas: every usable decal from `art/decals/source/` (see `art/decals/README.md`), cropped above the blurred band, alpha keyed from magenta (for `foam` from brightness; the owner's masks are used where they match, IoU ≥ 0.9), strips made seamless end to end; `atlas.json` maps `kind -> {x, y, w, h, strip: bool}`. Kinds: `puddle_1..6`, `bare_1..6`, `bank_1..4`, `moss_1..n`, `pebbles_1..n`, `path_edge_1..2`, `earth_edge_1..2`, `foam_1..2`, `tread_dry`, `tread_wet`.
- [ ] **Step 1: Write `prepare.py`;** run it; a seam test in the script: the mean wrap difference across each texture edge is no larger than 1.2 × the mean difference between neighbouring pixels inside it (prints a table and exits non-zero on a failure).
- [ ] **Step 2: Look** at each texture tiled 3 × 3 and at the atlas with the image reader; no visible seam, cross or repeated feature at a 3 × 3 tiling.
- [ ] **Step 3: Commit** `feat: tileable ground textures and the decal atlas`.

### Task 11: Painted ground in the game

**Files:**
- Create: `src/render/textures.js`, `src/render/decals_view.js`
- Modify: `src/render/terrain_view.js`

**Interfaces:**
- Produces:
  - Ground shader (research §1): per fragment the two strongest ground channels blended by their height textures (grass grows over earth at its high points first, mud fills the low points), anti-tiling by two offset fetches blended by a noise (offsets only, no rotation, so grass strokes keep their direction), a macro colour variation over the island (low-frequency noise from the level's coordinates plus the `_2` variants) for G1's yellow-olive to green patchwork, slope-dependent earth and rock (G5).
  - `createDecalsView(level, atlas, quality) -> {group}`: decals draped on the terrain (grids following the height), alpha from the atlas, ordered under props. Puddles reflect a sky colour (`#8f9aa3` towards the zenith), glint towards the sun, and lie flat; strips (path and earth edges) follow their decal's length.
- [ ] **Step 1: Implement;** keep the flat-colour path as `textures:low`.
- [ ] **Step 2: Visual check** on `kit_showcase` and `test_patch`: G1, G2, G3, G4, G5, G6, C2, C3 next to the crops `grass_patchwork`, `earth_patch_pebbles`, `path_winding`, `mud_low`, `puddle`, `eroded_bank`; no repetition visible at the default view and in the overview. Log frame ms for `textures` in `docs/cost-log.md`.
- [ ] **Step 3: Commit** `feat: painted ground with height blending and decals`.

### Task 12: ★ Review moment (b): the ground — owner

- [ ] **Step 1:** Screenshots of `kit_showcase` and `test_patch` with the textures next to the ground crops into `shots/review_b/`; `docs/reviews/2026-12-review-b.md` with grades.
- [ ] **Step 2: STOP.** Ask the owner for the verdict; feed it back into Tasks 10 and 11 before continuing.

### Task 13: Sea and coast

**Files:**
- Create: `src/render/water_view.js`
- Modify: `tools/blender/level_lib.py` (`shore.png` from the waterline), `tools/blender/kit/props.py` (foam ring on coast rocks, if not done in Task 6), `src/main.js`

**Interfaces:**
- Produces `createWaterView(level, quality) -> {group, update(time)}` (research §6): deep water `#3f6f8f`, shallows `#5f9a9a` by water depth (`-sampleHeight`), the seabed showing through in the first metres, a fine directional wave normal (generated tiling normal map), three or more broken foam bands parallel to the shore from `shore.png` that move slowly towards it and break up by noise, sparkle towards the sun that washes into the haze (S5, L4); foam rings on coast rocks belong to the rock props.
- [ ] **Step 1: Implement;** visual check on `kit_showcase` and `test_patch` against crops `foam_lines`, `deep_water`, `beach_wet_edge`, `rock_coast`: S1, S2, S3, S4, S5, K5 hold; no hard edge between land and sea. Log `water` cost.
- [ ] **Step 2: Commit** `feat: sea, shallows, foam bands and sparkle`.

### Task 14: Island 01

**Files:**
- Create: `levels/island_01/build.py`, exported `levels/island_01/*`, `tests/island_01.test.js`
- Modify: `tools/blender/level_lib.py` (`erode()`), `src/main.js` (default level)

**Interfaces:**
- Produces: an island about 1 km long with the bay base (fleet) at one end and the rock massif base (mountain faction) at the other; at least two routes between them; hills with banks, muddy lows, winding paths, tree groups of both families, rock outcrops along cliffs and coast, beaches and grass or rock reaching the water. Everything recognisable as a shape is placed explicitly in `build.py`; small detail comes from `fill_detail()`. A fisherman's hut (old, weathered, half broken: plank walls, a sagging roof with holes, a crooked door; style matched to the kit; built for breaking with planks and roof pieces as separate `_PART` numbers) stands at the bay base's shore; it is a new kit kind `hut_fisher` made in `tools/blender/kit/props.py` (owner's request, 2 December 2026). `erode()` runs after the stamps and before the bake: wear and earth on slopes and along paths, run-off lines in banks, softening where stamps overlap (research §8).
- [ ] **Step 1: Write the failing test** `tests/island_01.test.js`: the level loads, `checkLevel` returns `[]`, every prop stands on the ground, and a tank drives from base to base without leaving drivable ground (as in `tests/game.test.js`).
- [ ] **Step 2: Write `build.py`;** build twice (identical hashes); run `npm test`. Expected: PASS.
- [ ] **Step 3: Visual check:** five default-view screenshots at chosen places (a coast with rocks, a tree group, a muddy low, a hill with a bank, a base site) and the overview; every target L1 to S5 and "What to avoid" graded next to the matching crops; no straight line or 120° corner in relief, ground or coast.
- [ ] **Step 4: Commit** `feat: island 01, built by hand from the kit`.

### Task 15: Screen effects

**Files:**
- Create: `src/render/effects.js`
- Modify: `src/main.js`, `src/render/stage.js`

**Interfaces:**
- Produces `createEffects(renderer, scene, camera, quality) -> {render(), resize(w, h)}` behind the `effects` layer: tilt-shift blur at the top and bottom of the screen (strength by screen y, centre band sharp), soft contact shadows (a light screen-space ambient occlusion), a gentle warm glow towards the sun corner. Also a light atmospheric veil (owner, 2 December 2026): the board has a faint milky haze over the whole island that grows towards the edges of the view, strongest at the top and towards the sun (aerial perspective, L4) — light and warm, never fog ("donker of nevelig" is a rejected direction); tuned against the board's edge and corner values. The vignette stays a page overlay. With `effects:off` the plain renderer path is used.
- [ ] **Step 1: Implement;** visual check on `island_01` against the full board: the top and bottom blur match the board's, contact shadows ground props without dirtying open ground, the glow does not wash out the scene. Log `effects` cost.
- [ ] **Step 2: Commit** `feat: tilt-shift, contact shadows and sun glow as a quality layer`.

### Task 16: ★ Review moment (c): the first complete island — owner

- [ ] **Step 1:** The comparison set for `island_01`: the five default views and the overview next to the board and crops in `shots/review_c/`; `docs/reviews/2026-12-review-c.md` with every target graded and the cost log summarised.
- [ ] **Step 2: STOP.** Ask the owner for the verdict; feed it back as fix rounds.

### Task 17: The tank and its permanent tracks in the new world

**Files:**
- Create: `src/render/tank_view.js`, `src/render/wear_map.js`
- Modify: `src/main.js`, `src/render/terrain_view.js`

**Interfaces:**
- Produces:
  - Tap a point to drive (gestures `onTap` → `raycastLevel` → `orderMove`), the route as a line with a ring on the destination, a short red ring on a refused tap (`blocked` or `unreachable`); the clock of `game.js` drives the sim; the placeholder tank (hull, turret, gun, two tracks, about 7 m, a colour that stands out against grass and mud) follows the ground, tilts with the slope, gets muddy underneath from `tank.mud`, casts its shadow into the small moving-object shadow map (P5).
  - `createWearMap(level) -> {texture, stampNew(tracks), restampAll(tracks)}` (research §3): a CPU-held RGBA map at 0.25 m over the level, uploaded in dirty rectangles with `copyTextureToTexture` and `generateMipmaps = false`; R churned earth and rut depth, A wetness; stamps from `game.tracks` with the `tread_dry` / `tread_wet` decals as the rib pattern (P1), wet ruts darker than mud with glints in the sun (P2), wider and messier stamps when turning on the spot (P3); `restampAll` after a context loss. The cost per frame does not depend on the number of stamps.
  - Spray (P4): behind the tracks while driving, at most 120 particles as one point cloud: brown clods and spray in mud, a light dust cloud on dry earth, nothing when standing still; amount follows the speed; picture only, not in the game state.
- [ ] **Step 1: Implement;** check by driving in `island_01` through mud and over grass: P1, P2, P3, P4, P5 next to the crop `tank_tracks`; tracks persist after driving 10 minutes (`?debug` shows the stamp count) without the frame time rising.
- [ ] **Step 2: Run** `npm test`. Expected: PASS.
- [ ] **Step 3: Commit** `feat: drive the tank in the hand-built world, with permanent tracks`.
