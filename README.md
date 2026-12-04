# team-tanky

A browser tank game for phones, played on a hand-built island seen from above.

**Where it stands: the hand-built world.** The island is shaped by Blender scripts and exported as a level folder (`levels/<name>/`). The page loads a level and shows its ground in a warm, low-sun look, painted with the owner's ground textures and decals (bare patches, path and earth edges, moss, pebbles, eroded banks) and standing water in the muddy lows, with the light and shadow of the hills baked in Blender. The kit props stand on it: pines, bushes, granite piles, coast rocks with foam, boulders and stones, with live sun shadows, the hills' baked shade on their trunks, and rule-filled grass tufts, pebbles and stones near the camera. Screen effects finish the board's look: a tilt-shift blur at the top and bottom of the screen, soft contact shadows, a light warm veil that grows towards the top and the sun, and a gentle sun glow. You can pan and zoom over it. Water, the tank and its tracks follow in the next tasks.

## Run it

No build step: the browser loads the files as they are. Three.js r160 is included in `vendor/`. The server (`server/main.js`, Node 26) serves the files and runs the online match; its one dependency is `ws`.

**Three.js version.** Keep `vendor/three.module.js` and `vendor/addons/` at r160 unless you re-check the screen effects: `src/render/effects.js` relies on r160 internals to keep the scene's colours exact in its render target (see its header). On another revision it warns in the console, and with `?debug` the first frame is compared with the plain path (`tanky.effects.checkColour()`).

```bash
npm ci                          # once, and after package-lock.json changes
PORT=8080 node server/main.js   # or: PORT=8080 npm start
```

Open `http://localhost:8080/` on the computer. On a phone in the same network, open `http://<computer's LAN IP>:8080/` (find the IP with `ipconfig getifaddr en0` on a Mac). Hold the phone in landscape. On iPhone, "Add to Home Screen" runs it without the browser bars.

Controls: drag to pan, pinch or use the mouse wheel to zoom. On a phone (the same test as for the preset below) the view is 30 m wide at the closest and 350 m at the widest, by the owner's decision: wider shows the woods as specks on a 6" screen and costs the most to draw. On anything else it zooms from 40 m to the whole island. The limits follow the device, not the preset (`src/render/quality.js` `ZOOM_LIMITS`); `?view=overview` on a phone starts at 350 m. Closer than 130 m the camera focuses on the ground you look at rather than on the island's average height, so the closest zoom shows 30 (40) m of the 26 m Tableland as of the beach, and it never goes into the ground or the props: where tall pines, rocks or a cliff would come closer to it than its near plane it stays higher and shows more, coming back down over open ground (`src/render/camera_rig.js`, `src/render/camera_ground.js`). From 130 m out (every opening view) it is placed exactly as before.

The server, `node server/main.js`:
- **Port:** `PORT` (default 80). One HTTP port for the files and the WebSocket at `/ws`.
- **Levels:** every level of the level choice (`src/net/levels.js`: `island_01` Large, `island_02` Small, `island_03` Tiny) is loaded from `levels/` once at start and kept in memory (about 72 MB). The first player to tap Play chooses the match's level; the second player, the computer opponent and every rematch play it, and it is open again once the lobby is cleared. Each match gets a fresh navigation grid on its level. `LEVEL` (default `island_02`) is only the level of a Play that names none.
- **Files:** only what the browser loads (`index.html`, `style.css`, `version.txt`, `src/`, `vendor/`, `assets/`, `levels/`), with `Cache-Control: no-cache`, content ETags and gzip (`server/static.js`; it replaced nginx).
- **The match:** two players. The first to tap Play gets side 0 (west), the second side 1, and the match runs at 30 steps a second with snapshots 15 times a second (`server/lobby.js`, messages in `src/net/protocol.js`). A phone that drops out comes back to its side with its token; with both players gone for 120 s the match ends. One player gone keeps the match and both seats, so a player who comes back on another device or in a private window (a new token) is told the match is full. To free the lobby, both close the page and wait 2 minutes.
- **The computer opponent:** a player left waiting `BOT_WAIT` seconds (default 15; `BOT_WAIT=off` turns it off) gets a match against the computer, which takes the free side (`src/sim/bot.js`). The player is not told: the waiting screen, the match and the end screen are the same as against a person, and [Rematch] starts the next match against it at once. A second player who taps Play before the wait is over gets the normal two-player match; one who taps Play during a match against the computer (or on its end screen) takes over the computer's side at once, with its tanks as they are, and the first player plays on. A third visitor, with both sides held by players, sees "Match in progress". For testing, `?bot=now` in the page's URL makes [Play] start the match against the computer at once (`BOT_WAIT=0` does the same for every player).
- **Stopping:** Ctrl-C (or SIGTERM).

**Playing online** (the default page, without `?sandbox`): open the server's address on both phones, in landscape. The island loads behind a [Play] card, with the level choice under it: Large, Small or Tiny (Small at first; the last choice is remembered on the phone). The first player to tap Play chooses the island and waits; the other phone switches to that island by itself ("Loading the island…", a reload with `?level=`) and its choice buttons are gone. The first player waits ("Waiting for the other player…"), and the second starts the duel. Each camera starts at the player's own base: west bay for the first player, east massif for the second. Orders work as in the sandbox (tap a tank, [All], tap the ground or an enemy). They go to the server at once, and the ring shows straight away; a red ring means the server could not route there. A third visitor sees "Match in progress" and can look around the island. The end screen has [Rematch], and a new match starts when both players have tapped it.
- **Locked screen or Wi-Fi drop:** the page reconnects by itself (after 0.5 s, doubling to 5 s between tries), at once when the screen comes back on. It keeps its side through the token in `localStorage['tanky.token']` and gets the whole match state again. The screen stays on while a match runs (wake lock, where the browser has one).
- **Server redeploy:** the page reloads once the server is back.
- **Two players on one computer:** they need two browser profiles (or a private window), because the token is shared per profile.
- **Code:** `src/net/online_game.js` (the page side); `client.js` (connection, reconnect, wake lock); `online_view.js` (snapshots to plain data for the views); `interp.js` (drawn 100 ms behind the newest snapshot, interpolated); `src/ui/play_overlay.js`.

`python3 -m http.server 8080 --bind 0.0.0.0` still serves the page for `?sandbox`, without online play.

### URL options

| Option | Effect |
|---|---|
| `?sandbox` | Play a whole duel on this device, with no server (milestone 1's single-device mode; a test tool later). Both sides start at their bases (3 light and 2 heavy tanks each) and you order either side: tap your tank to select it (tap it again to deselect; a double-tap selects every tank of that kind on screen), tap the ground to send the selected tanks there (a pale ring at the point; a short red ring when nowhere near it can be reached), tap an enemy to attack it with the selected tanks (a short amber ring on it; red when the order is refused), and [All] at the bottom left selects all your tanks. The West / East switch at the bottom right picks the side you order (the HUD shows that side's view) and moves the camera to it. A tap within 28 px of a tank hits it, and the nearer of two overlapping tanks wins. Selected tanks show a ring, and while they drive their route and destination. Combat is on screen: shells as small dark tracers, muzzle flashes, explosions (a brief fireball, thrown clods or metal bits that fall back, a dark smoke column that rises, drifts and lingers; a miss on land throws more earth than fire, a miss in the water a white column of spray, a kill a clearly bigger blast), craters in the ground (sized by the gun, each with its own shape, a scorched bowl, a lighter rim of thrown earth), burnt-out wrecks that smoke for about half a minute, health bars over damaged and selected tanks, and the capture ring on the central plateau in the holder's colour. The match HUD at the top centre shows the clock (10:00 counting down) and the plateau bar; at the end a screen says who won and why, and [Rematch] (it takes taps after 0.7 s) starts a fresh duel and brings the camera back to your tanks. Without `?view` the camera starts on the west side's tanks. The match runs in the page on the fixed-step clock of `src/sim/drive.js`, every frame drawn until the result; afterwards the page draws on demand again once the smoke has gone. Code: `src/sim/match.js` (the rules), `src/sim/stepping.js` (when the page steps), `src/render/tank_view.js` (tanks, wrecks and ground marks), `src/render/combat_view.js` (shells, effects, craters, the capture ring), `src/input/selection.js`, `src/ui/hud.js`, `src/ui/match_hud.js`, `src/ui/health_bars.js`. |
| `?level=island_01` | Which level folder under `levels/` to load. Without it the online page opens on the level last chosen on this device (the level choice on the Play card), else `island_02`; the sandbox on `island_01`. `island_01` is the large island, `island_02` the small one (half the size), `island_03` the tiny one (two thirds of island 02). Online the match's level wins: a page on another island moves to it. If it cannot be loaded or is invalid, the error is shown and no world appears. |
| `?view=overview` | Start fully zoomed out (on a phone: at the 350 m limit). |
| `?view=x,z,width` | Start with the focus at (x, z) and a view `width` metres wide. Without `?view` the page opens on the level's own opening view (`"view": [x, z, width]` in its `level.json`, set by its build script as `level.view`; island_01 opens on a scene composed after the board), or at the bay base when the level has none. |
| `?preset=medium` | Quality preset: `high` (a MacBook or laptop; the look as designed), `medium` (a recent phone such as the iPhone 16) or `low` (an old phone such as the OnePlus 7). It sets every quality layer at once (levels in `src/render/quality.js` `PRESETS`) and is remembered on the device (localStorage), so later visits without `?preset` keep it. On a first visit without a remembered choice a phone (a coarse pointer and a screen whose shorter side is at most 600 CSS px) starts at `medium`, anything else at `high`. `?preset=auto` forgets the remembered choice. On `medium` and `low` the combat effects are bounded for the phone's fill (`src/render/combat_fx.js` `FX_PRESET`): fewer particles per blast (0.8 and 0.6), a point never wider on screen than 35 % / 30 % of the canvas height (a bigger puff is drawn at that size and faded), and the closer the zoom, the fewer and smaller the puffs; `high` keeps the full effects. Also a row of buttons at the top of the debug panel (which reloads without `?q`). |
| `?q=textures:low,detail:low` | Quality layers, over the preset: each one named here wins over the preset for its layer. Wired so far: `textures` (`high` painted ground and decals, `medium` the same at half the texture size (a quarter of the memory), `low` flat colours, no decals), `detail` (`high`, `low`, `off`: the ground grid's density and the small detail props: all tufts, pebbles and stones out to 380 m from the camera, a fixed half out to 240 m, or none) `shadows` (`high`: cached 4096 shadow map, every prop casts; `low`: 2048, only trees and rock piles cast; `off`: no shadows) and `effects` (`on`: the screen effects below; `off`: the scene is drawn straight to the canvas). `resolution` (`high`, `medium`, `low`: the device pixel ratio drawn is at most 2, 1.5 or 1; a phone's 3 is never drawn; the adaptive resolution below works under that cap) `water` (`high`: the sea with depth colour, waves and foam, redrawn up to 30 times a second while it is on screen; `low`: a flat opaque sea, drawn only on demand) and `geometry` (`full`: the laptop's; `screen`, the phone presets: the props in 512 m sectors instead of 128 m, so fewer draw calls; only the decals in view drawn; and beyond the distance where a prop is no bigger on the phone than on the laptop at 300 m, about 130 m on an iPhone, the trees drawn with their mid models (`assets/models/pine_*_mid.glb`: the near tree without its clumps' undersides, about 70 % of the triangles) and the small contact blobs with 4 x 4 quads instead of 8 x 8; the near-to-far switch stays at 300 m, as on the laptop). On every preset only the contact blobs in view are drawn. Unknown layers or levels are ignored with a console note. |
| `?bot=now` | Online, for testing: [Play] starts the match against the computer at once instead of waiting for a second player (see "The computer opponent" above). |
| `?debug` | Open the debug panel at load (the preset and where it came from, the pixel ratio drawn, draw calls, triangles, the preset buttons, a button per quality level, and a "grid" toggle). The gear button at the top left opens and closes it at any time; choosing another preset or quality level reloads the page with it, at the same camera view. While the panel is open every frame is drawn, so the frame rate at the top right is real. |
| `?grid` | Debug overlay, a design and checking aid that is never part of the look: a honeycomb (10 m across the flats) draped on the ground by the terrain shader, so it follows slopes and cliffs, its lines coloured by the share of blocked 2 m nav cells in each hex (green open, amber partly, red mostly blocked), and a red tint on every cell a tank cannot enter (water, slopes steeper than `MAX_SLOPE_TAN`, rock, trees and rock formations; mud in faint orange), from `buildNavGrid`. Also a checkbox in the `?debug` panel. Off, it costs nothing (the shader branch is a define). The sea is no-go by definition: its shallows show the red of the ground below, the deep sea hides it. Code: `src/render/grid_overlay.js`, `src/world/hexgrid.js`. |

Options combine, for example `?level=vignette&view=overview`.

### Phones: frame rate readout, presets and adaptive resolution

The small readout at the top right is always on screen, for example `58 fps 17.2 ms · 1.5x · medium`: frames per second and milliseconds per frame, the pixel ratio drawn, and the preset. The game draws only when something changes, so the frame rate is measured only while it draws continuously (a finger or mouse button down, the mouse wheel, the debug panel open); idle it keeps the last measured value, or shows a dash before the first. To report a number from a phone: open the debug panel (or keep a finger on the map and pan) for a few seconds and read the line.

The target is at least 30 frames a second on the owner's phones, and smoothness beats sharpness. While the game draws continuously, `src/render/adaptive_resolution.js` lowers the pixel ratio in steps of 0.25 when 30 fps is missed (a mean frame time above 35 ms over the last 30 frames, the three slowest left out, so a single hitch does not count; the first second after loading is not sampled), down to 1 at the lowest (one pixel per CSS pixel). It raises the ratio again, towards the preset's cap (the `resolution` layer, and never above the screen's own ratio), only when the higher ratio would still run at about 60 fps (a predicted frame time of at most 17 ms), so a phone running near 60 fps is never pushed down to 30 for sharpness; in between it holds. On a 60 Hz screen frames are never shorter than 16.7 ms, so there a lowered ratio comes back only with a reload; on a 90 or 120 Hz screen it climbs again. With the screen effects on, the step from 2 to 1.75 is skipped (it would only turn on 2x MSAA in the effects target, which measured no cheaper). Nothing reloads: the canvas and the screen effects' render targets follow the new size. Measurements and the reasons for each preset's levels are in `docs/cost-log.md`.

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

Uses the test runner built into Node (`node --test`); run `npm ci` first, for `ws` (the server tests start a real server and connect to it). Needs Node 26: Node 22 and 24 cannot run `node --test` on a directory.

`tools/screenshot.sh "<query>" <out.png>` takes a headless Chrome screenshot of the running page (server on port 8080) into `shots/`, for example `tools/screenshot.sh "level=test_patch&view=overview" overview.png`. `--phone` emulates a phone in landscape (844 x 390, device pixel ratio 3, touch and a coarse pointer), `--scale <n>` sets the device pixel ratio, and `--profile <dir>` keeps the Chrome profile (and so localStorage) between runs. `tools/compare.py` places a screenshot next to a crop of the reference board.

## Deploy

`origin` is Forgejo on jarvis (`git.home.mycreativity.nl/mycreativity/team-tanky`). A push to `main` deploys: Forgejo Actions (`.forgejo/workflows/ci.yml`) runs `npm ci` and the tests, and only when they pass asks Coolify to build the `Dockerfile` and serve it at https://team-tanky.home.mycreativity.nl (LAN and VPN only). The image is `node:26-alpine` (pinned by digest) running `node server/main.js` as the `node` user on container port 80 (host port 3005, through Traefik; the WebSocket at `/ws` goes through the same router). `/version.txt` there shows the deployed commit. Work happens on feature branches and is merged or fast-forwarded into `main` to deploy. Forgejo mirrors every push to `github.com/mycreativity/team-tanky`; the remote `github` is kept for pushing there directly. Setup and gotchas: the home lab wiki, Services, team-tanky.

## Where things are

| Path | What |
|---|---|
| `docs/superpowers/specs/` | The design |
| `docs/superpowers/plans/` | The build plan and the visual targets |
| `art/LOOK_AND_FEEL.md`, `art/boards/` | The look, and the reference art boards |
| `levels/` | Level folders, each with its `build.py` and the exported files |
| `assets/textures/`, `assets/decals/` | Ground textures and the decal atlas the game loads (made by `tools/textures/prepare.py`) |
| `tools/blender/` | The Blender level pipeline and the prop kit |
| `src/sim/` | Game rules: the match, driving, routes (plain JavaScript, no Three.js) |
| `src/net/` | The messages between the server and the page, and the page's online play (connection, interpolation, snapshot adapter) |
| `server/` | The Node server: static files, the lobby and the match loop |
| `src/world/` | The level as data: file format, ground questions, navigation grid, level check |
| `src/level/` | Loading a level folder in the browser |
| `src/render/` | Drawing with Three.js |
| `src/input/` | Taps, drags and pinches; the tank selection |
| `src/ui/` | Buttons and panels over the canvas |
| `tests/` | Tests |
| `GAME_DESIGN.md` | The first concept, now outdated |
