# team-tanky

A browser tank game for phones, played on a hand-built island seen from above.

**Where it stands: the hand-built world.** The island is shaped by Blender scripts and exported as a level folder (`levels/<name>/`). The page loads a level and shows its ground in a warm, low-sun look, painted with the owner's ground textures and decals (bare patches, path and earth edges, moss, pebbles, eroded banks) and standing water in the muddy lows, with the light and shadow of the hills baked in Blender. The kit props stand on it: pines, bushes, granite piles, coast rocks with foam, boulders and stones, with live sun shadows, the hills' baked shade on their trunks, and rule-filled grass tufts, pebbles and stones near the camera. Screen effects finish the board's look: a tilt-shift blur at the top and bottom of the screen, soft contact shadows, a light warm veil that grows towards the top and the sun, and a gentle sun glow. You can pan and zoom over it. Water, the tank and its tracks follow in the next tasks.

## Run it

Static files, no build step and no dependencies. Three.js r160 is included in `vendor/`.

**Three.js version.** Keep `vendor/three.module.js` and `vendor/addons/` at r160 unless you re-check the screen effects: `src/render/effects.js` relies on r160 internals to keep the scene's colours exact in its render target (see its header). On another revision it warns in the console, and with `?debug` the first frame is compared with the plain path (`tanky.effects.checkColour()`).

```bash
python3 -m http.server 8080 --bind 0.0.0.0
```

Open `http://localhost:8080/` on the computer. On a phone in the same network, open `http://<computer's LAN IP>:8080/` (find the IP with `ipconfig getifaddr en0` on a Mac). Hold the phone in landscape. On iPhone, "Add to Home Screen" runs it without the browser bars.

Controls: drag to pan, pinch or use the mouse wheel to zoom.

### URL options

| Option | Effect |
|---|---|
| `?level=island_01` | Which level folder under `levels/` to load; the default is `island_01`. If it cannot be loaded or is invalid, the error is shown and no world appears. |
| `?view=overview` | Start fully zoomed out. |
| `?view=x,z,width` | Start with the focus at (x, z) and a view `width` metres wide. Without `?view` the page opens on the level's own opening view (`"view": [x, z, width]` in its `level.json`, set by its build script as `level.view`; island_01 opens on a scene composed after the board), or at the bay base when the level has none. |
| `?q=textures:low,detail:low` | Quality layers. Wired so far: `textures` (`high` painted ground and decals, `low` flat colours, no decals), `detail` (`high`, `low`, `off`: the ground grid's density and the small detail props: all tufts, pebbles and stones out to 380 m from the camera, a fixed half out to 240 m, or none) `shadows` (`high`: cached 4096 shadow map, every prop casts; `low`: 2048, only trees and rock piles cast; `off`: no shadows) and `effects` (`on`: the screen effects below; `off`: the scene is drawn straight to the canvas). `resolution` (`high`, `medium`, `low`: the device pixel ratio drawn is at most 2, 1.5 or 1; a phone's 3 is never drawn). `water` is parsed but not used yet. Unknown layers or levels are ignored with a console note. |
| `?debug` | Open the debug panel at load (frame time, draw calls, triangles, a button per quality level, and a "grid" toggle). The gear button at the top left opens and closes it at any time; choosing another quality level reloads the page with it, at the same camera view. |
| `?grid` | Debug overlay, a design and checking aid that is never part of the look: a honeycomb (10 m across the flats) draped on the ground by the terrain shader, so it follows slopes and cliffs, its lines coloured by the share of blocked 2 m nav cells in each hex (green open, amber partly, red mostly blocked), and a red tint on every cell a tank cannot enter (water, slopes steeper than `MAX_SLOPE_TAN`, rock, trees and rock formations; mud in faint orange), from `buildNavGrid`. Also a checkbox in the `?debug` panel. Off, it costs nothing (the shader branch is a define). The sea is no-go by definition: its shallows show the red of the ground below, the deep sea hides it. Code: `src/render/grid_overlay.js`, `src/world/hexgrid.js`. |

Options combine, for example `?level=vignette&view=overview`.

### Screen effects (`effects` layer)

`src/render/effects.js` draws the scene into a render target with a depth texture and finishes it in three passes: soft contact shadows (a light screen-space ambient occlusion at half size, only where something rises steeply next to a surface, so open ground stays clean), a depth-aware blur of them, and one composite to the canvas with the tilt-shift blur (by screen height, a little more for far points; the centre band stays sharp), the contact shadows, the veil (a faint warm milky haze, strongest at the top and towards the sun, clear at the bottom) and the sun glow. How much of each a part of the screen gets comes from `src/render/effects_maps.js` (no Three.js, tested), tuned against the board (numbers in the Task 15 report). The corner vignette stays a CSS overlay. Costs are in `docs/cost-log.md`. With `?debug`, `tanky.effects.show(n)` shows one effect's amount in grey (1 contact shadows, 2 veil, 3 blur, 4 glow, 0 the picture) and `tanky.effects.mix.set(blur, shadows, veil, glow)` scales them (1 = as tuned). The effects path antialiases its render target like the canvas (4x MSAA) at a pixel ratio of 1, with 2x from 1.5 and none from 2 (a pixel is then a quarter of a CSS pixel, and MSAA under the blended sea cost about 2 ms at 3200 x 1800). Nothing at or below the sea surface gets contact shadows (`SEA_SURFACE_Y` + `SEA_SHADE_MARGIN` in `effects_maps.js`), so the water is never darkened by the seabed under it or by a rock standing in it.

## Build a level

Each level folder holds a `build.py` that shapes the level through `tools/blender/level_lib.py`. Blender 5.2 turns it into the files the game reads (`level.json`, `height.u16`, the ground, bake and shore PNGs, `props.json`, `decals.json`). From the repository root:

```bash
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
    --python tools/blender/build_level.py -- test_patch
```

The output is byte-identical on every run. The file format is described at the top of `src/world/level.js`.

## Tests

```bash
npm test
```

Uses the test runner built into Node (`node --test`), no packages to install. Needs Node 26: Node 22 and 24 cannot run `node --test` on a directory.

`tools/screenshot.sh "<query>" <out.png>` takes a headless Chrome screenshot of the running page (server on port 8080) into `shots/`, for example `tools/screenshot.sh "level=test_patch&view=overview" overview.png`. `tools/compare.py` places a screenshot next to a crop of the reference board.

## Deploy

`origin` is Forgejo on jarvis (`git.home.mycreativity.nl/mycreativity/team-tanky`). A push to `main` deploys: Forgejo Actions (`.forgejo/workflows/ci.yml`) runs the tests, and only when they pass asks Coolify to build the `Dockerfile` (nginx with `deploy/nginx.conf`) and serve it at https://team-tanky.home.mycreativity.nl (LAN and VPN only). `/version.txt` there shows the deployed commit. Work happens on feature branches and is merged or fast-forwarded into `main` to deploy. Forgejo mirrors every push to `github.com/mycreativity/team-tanky`; the remote `github` is kept for pushing there directly. Setup and gotchas: the home lab wiki, Services, team-tanky.

## Where things are

| Path | What |
|---|---|
| `docs/superpowers/specs/` | The design |
| `docs/superpowers/plans/` | The build plan and the visual targets |
| `art/LOOK_AND_FEEL.md`, `art/boards/` | The look, and the reference art boards |
| `levels/` | Level folders, each with its `build.py` and the exported files |
| `assets/textures/`, `assets/decals/` | Ground textures and the decal atlas the game loads (made by `tools/textures/prepare.py`) |
| `tools/blender/` | The Blender level pipeline and the prop kit |
| `src/sim/` | Game rules: driving, routes (plain JavaScript, no Three.js) |
| `src/world/` | The level as data: file format, ground questions, navigation grid, level check |
| `src/level/` | Loading a level folder in the browser |
| `src/render/` | Drawing with Three.js |
| `src/input/` | Taps, drags and pinches |
| `tests/` | Tests |
| `GAME_DESIGN.md` | The first concept, now outdated |
