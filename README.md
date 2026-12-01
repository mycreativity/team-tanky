# team-tanky

A browser tank game for phones, played on a generated island seen from above.

**Where it stands: step 1, the island prototype.** A seed (or a map file) becomes one continuous 3D island built from hex tiles, in a warm, low-sun look. You can pan and zoom over it. Trees, the sea, the tank and its tracks follow in the next stories.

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
| `?seed=7` | Which island. Any text works; the default is 7. |
| `?map=path/to/map.json` | Load a map file instead of generating one. If it cannot be loaded or is invalid, the error is shown and no island appears. |
| `?view=overview` | Start fully zoomed out. |
| `?view=x,z,width` | Start with the focus at (x, z) and a view `width` metres wide. |

Options combine, for example `?seed=8&view=overview`.

## Tests

```bash
npm test
```

Uses the test runner built into Node (`node --test`), no packages to install.

`tools/screenshot.sh "<query>" <out.png>` takes a headless Chrome screenshot of the running page (server on port 8080) into `shots/`, for example `tools/screenshot.sh "seed=7&view=overview" overview.png`.

## Where things are

| Path | What |
|---|---|
| `docs/superpowers/specs/` | The design |
| `docs/superpowers/plans/` | The build plan and the visual targets |
| `art/LOOK_AND_FEEL.md`, `art/boards/` | The look, and the reference art boards |
| `src/sim/` | Game rules: hex grid, map, generator, routes (plain JavaScript, no Three.js) |
| `src/world/` | The shape of the world derived from the map: heightfield, ground blend |
| `src/render/` | Drawing with Three.js |
| `src/input/` | Taps, drags and pinches |
| `tests/` | Tests |
| `GAME_DESIGN.md` | The first concept, now outdated |
