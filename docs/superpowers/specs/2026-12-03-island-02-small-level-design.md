# Island 02: the small island

Date: 3 December 2026.

## Why

The owner chose to make the level half as large ("de helft zo groot"). He wants two things from it:

- faster matches, with contact sooner in a 5–10 minute game;
- a level that runs on smaller and older phones (the son plays on a OnePlus 7).

Island 01 stays as it is. Island 02 is a new level that keeps island 01's design ideas at about a quarter of the area. The controller made the layout calls below; the owner reviews the result.

## Size and fairness

- **Size:** about 550 × 290 m of land, inside a level of about 640 × 380 m with the sea around it (island 01 is 1100 × 580).
- **Symmetry:** a half-turn about the centre, as in island 01. Every feature that matters has a twin. Distances from each base to the capture ring and to each route match within 5 %.
- **Looks:** the two halves differ on purpose. The west is the bay with pines, the east is granite and the massif.

## Places

Kept from island 01:

- **Fleet Bay** (west base), with the fisherman's hut and a beach.
- **The Massif** (east base), under a smaller granite massif using the existing massif models.
- **The Tableland** in the centre:
  - about 100 × 80 m and about 14 m high;
  - an open top with the signal tower ruin and the capture site (r 12.5);
  - two ramps, one from each side. Each ramp is half-turn twinned and readable, with a grade of at most 16 %.
- **North route:** a gorge from the Tableland's north rim to the north coast, crossed only at the **Old Bridge**.
- **South route:** a stream from a small mire to the south beach, crossed only at the **Ford**. This is the twin of the bridge.
- **Mire:** a small mud field with standing water by the Ford. The mud must be drivable and slow, standing water included; see the separate mud fix.
- **Westwood and Eastwood:**
  - one wood on each side, each of a single tree family (pines west, round-crowned trees east), mixed only at the edges;
  - each wood has a woodcutter's hut;
  - each wood is big enough to hide a few tanks, with gaps tanks can drive through.

Dropped:

- the home plateaus (Pine Ridge and Massif Shoulder);
- the second mire wood;
- extra fields.

Each base sits on low, open ground with a gentle rise behind it.

Sites (`level.json` `sites`):

- one `capture` site;
- two `build_pad` sites per base (about 8 m);
- two `resource` sites per side, twinned.

## Density and budget

Props scale with area. That means about a quarter of island 01's roughly 13,000 props, so roughly 3,000–3,500, of which about 600 are trees. Woods keep the same density inside them; the reduction comes from less land.

Ground maps stay at 0.5 m per cell, which makes them about a quarter of island 01's size.

## Constraints

- **Pipeline:** the same as island 01: `levels/island_02/build.py` with `tools/blender/level_lib.py` and the kit (`landforms.py`, `props.py`, `rocks.py`, `structures.py`). Rebuilds are byte-identical. The format is island 01's `level.json`.
- **Tests:** a `tests/island_02.test.js` in the spirit of `tests/island_01.test.js`:
  - the routes and gates;
  - the bridge is the only way over the gorge and the ford the only way over the stream;
  - the plateau is reached only by ramps;
  - fairness within 5 %;
  - twins;
  - tree families;
  - sites by role;
  - base-to-base driving on every route.
- **Look:** island 01's look holds: the board `art/boards/r2-B-gestileerd-warm_REFERENTIE.jpeg`, with no generic scatter.
- **Default:** island 02 becomes the default level once the owner approves it. Until then it is reachable with `?level=island_02`.
