# team-tanky

A browser tank game for phones, played on a hand-built island seen from above.

**Where it stands: the hand-built world.** The island is shaped by Blender scripts and exported as a level folder (`levels/<name>/`). The page loads a level and shows its ground in a warm, low-sun look, painted with the owner's ground textures and decals (bare patches, path and earth edges, moss, pebbles, eroded banks) and standing water in the muddy lows, with the light and shadow of the hills baked in Blender. The kit props stand on it: pines, bushes, granite piles, coast rocks with foam, boulders and stones, with live sun shadows, the hills' baked shade on their trunks, and rule-filled grass tufts, pebbles and stones near the camera. You can pan and zoom over it. Water, the tank and its tracks follow in the next tasks.

## Run it

Static files, no build step and no dependencies. Three.js r160 is included in `vendor/`.

```bash
python3 -m http.server 8080 --bind 0.0.0.0
```

Open `http://localhost:8080/` on the computer. On a phone in the same network, open `http://<computer's LAN IP>:8080/` (find the IP with `ipconfig getifaddr en0` on a Mac). Hold the phone in landscape. On iPhone, "Add to Home Screen" runs it without the browser bars.

Controls: drag to pan, pinch or use the mouse wheel to zoom.

### URL options

| Option | Effect |
|---|---|
| `?level=test_patch` | Which level folder under `levels/` to load; the default is `test_patch`. If it cannot be loaded or is invalid, the error is shown and no world appears. |
| `?view=overview` | Start fully zoomed out. |
| `?view=x,z,width` | Start with the focus at (x, z) and a view `width` metres wide. |
| `?q=textures:low,detail:low` | Quality layers. Wired so far: `textures` (`high` painted ground and decals, `low` flat colours, no decals), `detail` (`high`, `low`, `off`: the ground grid's density and the small detail props: all tufts, pebbles and stones out to 380 m from the camera, a fixed half out to 240 m, or none) and `shadows` (`high`: cached 4096 shadow map, every prop casts; `low`: 2048, only trees and rock piles cast; `off`: no shadows). `effects` and `water` are parsed but not used yet. Unknown layers or levels are ignored with a console note. |
| `?debug` | Show the debug panel (frame time, draw calls, triangles, quality layers). |

Options combine, for example `?level=test_patch&view=overview`.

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

Uses the test runner built into Node (`node --test`), no packages to install.

`tools/screenshot.sh "<query>" <out.png>` takes a headless Chrome screenshot of the running page (server on port 8080) into `shots/`, for example `tools/screenshot.sh "level=test_patch&view=overview" overview.png`. `tools/compare.py` places a screenshot next to a crop of the reference board.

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
