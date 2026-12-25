# Level reference

## What the sim needs

The frame of `valley_02` to `valley_04` sets tempo, building room and camera. Keep it unless the design says otherwise.

| | Value | Where |
|---|---|---|
| Size | 210 x 252 m from (0, 0), a rock rim, `field` = the whole level | `build.py` `SIZE`, `ORIGIN`, `FIELD` |
| Bases | exactly one `bay` (side 0, south, (105, 201)) and one `massif` (side 1, north, (105, 51)), 150 m apart, `startRadius` 12 | `level.base(...)` |
| Grid fit | even size; x 105 is odd, so the HQ (8 squares of 2 m wide) snaps to equal places | `valley_02/build.py` |
| Flat pad round each HQ | at least 40 x 30 m, less than 0.5 m height difference, all drivable, nothing that blocks within 4 m of it | `valley_03.test.js` |
| Building room | Plant and turrets within 40 m of the HQ (`hqRadius`), extensions within 24 m (`hallRadius`), the Plant (`awayFromEnemy` in `STRUCTURES`) never within 100 m of the enemy start (`enemyStart`), tilt at most 3 m (`maxTilt`), 4 turrets a side (`turretCap`) | `RULES.build` in `src/sim/rules.js` |
| Computer's places | Plant 22 m behind its HQ, turrets 26 m to each side | `PLACES` in `src/sim/bot_build.js` |
| Camera | `level.camera = "behind"`: each player looks from behind the own base; north is -z | `src/render/view_yaw.js` |
| Opening view | `level.view = (x, z, width)`; `valley_04`: (105, 126, 200) | |
| Zoom | `level.zoom = (min, max)` metres of view width; `valley_04`: 50 to 270 | |
| Drive speed by ground, m/s | path 9, earth 8, grass 7, sand 5, mud 2.5, rock 0; rock weight over 127 of 255 blocks | `GROUND_SPEED` (`src/world/level.js`), `navgrid.js` |
| Slopes | smoothed slope over 0.95 (tangent) blocks; uphill slows; a road or ramp climbs at most 20 % over 4 m, else the build fails | `MAX_SLOPE_TAN`, `PATH_MAX_GRADE` |
| Water | water where the ground is below 0.3 m; the sea blocks below -0.2 m; inland water drives at 2 m/s down to 1.2 | `navgrid.js` |
| Units | navigation cell 2 m, unit radius 1.9 m | `NAV_CELL`, `TANK_RADIUS` |
| Line of sight | terrain and blocking props and buildings block; trees do not (they give cover) | `src/sim/sight.js` |
| Trees | a single or sparse tree can be felled; a wood (4 or more other trees within 6 m) cannot | `RULES.trees`, `src/sim/trees.js` |
| Routes | at least two apart by more than 6 m (`two-routes`); inland water at least 2 cells from the sea | `level_check.js` |

`valley_04` paints one speed per kind of place on both banks (roads 9, the bed 6, all other ground 7) and lets the look differ (`dress()`, `level.ground_rule`). That keeps drive times equal without copying land.

The "speed follows the ground" rule also means: a paint change is a rules change. Route times again after it.

## Files of a level

Made by `tools/blender/build_level.py` from `levels/<name>/build.py`, through `tools/blender/level_lib.py` and `tools/blender/kit/` (`landforms.py`: paths, swells, earth patches). Blender 5.2; the output is byte-identical on every run. The format is described at the top of `src/world/level.js`.

```
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/blender/build_level.py -- <new name>
```

| File in `levels/<name>/` | Made by |
|---|---|
| `build.py` | you; defines `SIZE`, `ORIGIN`, `build(level)` |
| `level.json`, `height.u16`, `ground_a.png`, `ground_b.png`, `bake.png`, `shore.png`, `path_dir.png`, `props.json`, `decals.json` | the Blender build |
| `base_sites.json` | by hand (the two HQ spots and headings). The wiki names `tools/base_sites.mjs`; it does not exist. |
| `ground_far.tktx`, `.json`, `ground_far_1.tktx`, `.json` | `tools/textures/bake_ground_far.mjs`, one per side |
| `sizes.json` | `node tools/write_sizes.mjs` |

| File in `assets/levels/` | Made by |
|---|---|
| `<name>.jpg` (behind the versus and search screens) | `tools/level_pictures.mjs <name>`, page served (below) |
| `<name>_map.jpg` (ground of the small map) | `tools/level_pictures.mjs --map <name>`, no page needed |

```
python3 -m http.server 8254 --bind 127.0.0.1 & pid=$!
PORT=8254 node tools/level_pictures.mjs <name>
node tools/level_pictures.mjs --map <name>
kill $pid
```

The far bake needs Chrome, Python with numpy and Pillow, and `astcenc` 5.7.1 (README, "Compressed textures"). Bake after the last change to the level, with `valley_04`'s settings:

```
node tools/textures/bake_ground_far.mjs <name> --side 0 --texel 0.08 --block 8x8
node tools/textures/bake_ground_far.mjs <name> --side 1 --texel 0.08 --block 8x8
```

The level opens in the sandbox with `?sandbox&level=<name>`; `&vsbot` plays the computer.

## Checks and duels

```
node --test tests/<name>.test.js
node tools/balance.mjs --bots <seeds> --level <name>
node tools/balance.mjs --bots <seeds> --level <name> --swap
```

`<seeds>` 800 with and without `--swap` is the 1600 duels of #388. Ask the owner first. Use `--from <seed>` to split a run.

## The ground, per preset

From `PRESETS` in `src/render/quality.js`. The OnePlus 7 gets `low` by itself (weak GPU), the iPhone 16 `medium`, a laptop `high`.

| Layer | `high` | `medium` | `low` | What it does for the ground |
|---|---|---|---|---|
| `textures` | high | medium | medium | painted ground at full or half size |
| `compression` | off | astc | astc | textures stay compressed on the GPU |
| `ground` | full | full | light | `light`: only the strongest paint channel, plain wear |
| `groundFar` | shader | baked | baked | zoomed out: one texture read from the level's bake |
| `groundShadow` | taps | mask | mask | `mask`: prop and building shadows filtered once, one read a pixel |
| `shadowTaps` | full (17) | screen (9) | screen (9) | shadow samples per map and pixel on phones |
| `shadows` | high (4096) | high (4096) | low (2048, only trees and rock piles cast) | |
| `detail` | high | low (half) | off | small loose props |
| `geometry` | full | screen | screen | 512 m prop sectors, mid models sooner |
| `trees` / `farProps` | models / fixed | impostors / screen | impostors / screen | far props |
| Pixel ratio, start and cap (`resolution`) | 2 / 2 | 1.5 / 2 | 1.5 / 1.5 | |

The adaptive resolution can lower the ratio further.

### What #497 changed

1. `medium` and `low` got `groundShadow: mask` and `shadowTaps: screen`.
2. `medium` on an Adreno 642L also gets `ground: light` (`isMidGpu` in `src/render/quality.js`, used by `preset_choice.js`). No other phone does.
3. An Adreno with a letter after its number (619L) now counts as weak and gets `low`.

Galaxy A52s (Adreno 642L), in the app's WebView, 20 against 20 firing on `valley_04`, 823 x 384, pixel ratio 1.5, fps at 130 m / 200 m wide:

| | 130 m | 200 m |
|---|---|---|
| `medium` before | 26.6 | 28.6 |
| `medium` with mask and fewer taps, full ground (what other phones on `medium` run) | 33.3 | 37.5 |
| `medium` now on this phone (light ground too) | 56.2 | 60.1 |
| `low` before | 49.8 | 51.8 |
| `low` now | 60.3 | 60.3 |

The harness of that measurement is not in the repo.

A related lesson from the hangar on the same phone (#495): a unit shader with `discard` was expensive (20.8 fps, 40.8 without), and drawing the floor before the units cost too (30.7 with it drawn last).

## The budget: stay under `valley_04`

| | `valley_04` |
|---|---|
| Props | 30, of which 25 block, 9 kinds, 2 decals |
| Trees | 6 pines, 4 palms: no impostor atlas (`IMPOSTOR_MIN_TREES` 12) |
| Draw calls, triangles, widest zoom, `medium` | 33 and 34 calls, about 100,000 (#388, laptop) |
| Level files (`sizes.json`) | about 0.97 MB, plus 44 KB of level picture and map (not in the list) |
| Far bake | 2.7 MB a side (2625 x 3150, 0.08 m a texel), loaded after the first frame |
| Finer ground patches | none: `featurePatches(level)` returns `[]` |
| GPU memory | not recorded (`valley_03`: 175.9 MiB `medium`, 81.9 `low`, #357) |

- **Ground mesh:** phones draw it on a 4 m lattice. Where the height is more than 1 m off it in three joined 8 m blocks, a finer patch comes in (`src/render/rim_strips.js`). `valley_04` keeps its shapes within `MESH_OFF` (`to_mesh()`) and its steep sides at less than 1 m of fall per metre.
- **Far bake:** on a level with a `field` it takes over from about a 115 m view width on a phone (`FAR_SWITCH.field`, `src/render/ground_far.js`). The README's table is for `island_03`.
- **Props:** house, tree and rock-pile kinds need a middle and a far model (`MID_KINDS`, `hasFarModel` in `src/render/props_layout.js`). The distances are set by size on screen; a level sets nothing.
- **Decals:** the grass lips along roads are about 170 triangles each; `valley_04` has none along its roads.
- **Small props:** `valley_04` sets `level.detail_rule = lambda *_: None` and places every prop by hand.

## Measuring speed

A picture with the debug panel (draw calls, triangles, pixel ratio) on the laptop, with the game server or a static server on port 8080 (`PORT=<n>` for another):

```
tools/screenshot.sh "sandbox&debug&level=<name>&preset=medium&view=105,126,270" <name>-medium.jpg --phone --time
```

- `node tools/level_speed.mjs` (#500) plays the same busy fight on several levels in turn, a few rounds, and prints ms, draw calls, triangles and GPU memory side by side. A page draws one level for life, so it opens a new one each time.
- `--time` gives ms per render. Run it several times, and `valley_04` in turn with yours: runs differ.
- A battle for the fight: with `?debug&sandbox`, `wolfram.sandbox.spawn(side, kind, x, z)`, then `attack` or `fight` (`src/main.js`).
- `node tools/film/film.mjs busy_fight.js <folder> --query preset=medium` films 15 against 15; `--count` gives layers, calls and triangles. Its coordinates are for one level: check the scene first.
- `node tools/first_times.mjs` (2 min, needs the test database) must end with exit code 0 on the new live level: nothing is made for the first time in a battle. `--level <name>` picks the level (without it the server chooses). Its spots are set for `valley_04`.
- **On an Android phone:** `tools/phone/phone.mjs`, `match.mjs` and `split.mjs` expect Chrome's DevTools forwarded to port 9333 (`adb forward tcp:9333 localabstract:chrome_devtools_remote`) and the page at `localhost:8189` on the phone (`adb reverse tcp:8189 tcp:<server port>`). `phone.mjs <tabId> "<query>"` times frames; `split.mjs` times a render with each top part of the scene hidden in turn (ms per render, not fight fps).
- Put both numbers in the issue. Slower than `valley_04`: fix it in the same issue, first what a small screen cannot show.

## Going live

The list comes from the commit that made `valley_04` live (`47305715`) and its neighbours.

| Place | Change |
|---|---|
| `src/net/levels.js` | new entry in `LEVELS` (`title`, `label`, `blurb`). Server and app bundle follow it. Beside the others: nothing more, the server chooses per battle a level that every page in it has (`levelFor` in `server/journey/manager.js`, #500). In the place of another: also `DEFAULT_LEVEL`, and the old one into `RETIRED_LEVELS`. |
| `src/net/protocol.js` | `PROTOCOL_VERSION` one higher than on `origin/main`, with a line in the comment, **only when `FIRST_LEVEL` leaves the game**: an app that names no levels gets that one, and every newer app says which it has |
| `style.css` | `--level-still` |
| `src/journey/debug/states.js` | the two states that name the level |
| `art/brand-v2` | the screens that show the picture or name, in the design first; `Design: <hash>` in the commit |
| `levels/<name>/` | far bakes of both sides, `sizes.json` |
| `assets/levels/` | `<name>.jpg`, `<name>_map.jpg` |
| `tests/<name>.test.js` | new |
| `tests/bot_valley.test.js` | `SOUTH` = the share you measured; check the first-shot band (75 to 150 s); header numbers |
| `tests/level_select.test.js`, `app_bundle.test.js`, `protocol_version.test.js`, `analytics.test.js`, `camo_tones.test.js` | name the level or the version |
| `tools/duel_matrix.mjs` | `ARENA_LEVELS` |
| `server/main.js`, `src/main.js` | comments that name the level, only |
| `README.md`, wiki `Game-Overview` (Levels) | the new level |

Then AGENTS.md rule 7: merge, the full `npm test` once, push `main`, check `/version.txt`. Afterwards read the speed records of the first battles (Dashboard of `/admin`, Speed).
