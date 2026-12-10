# Smoother, more realistic units with camouflage and unit numbers: design

Date: 2026-12-09. Branch: `feat/smooth-units` (from `feat/polish`).

## Intent

The four units (`tank_light`, `tank_heavy`, `tank_salvage`, `tank_buggy`) are built in
`tools/blender/kit/tanks.py` from boxes, cylinders and wedges with flat normals. Next to the
owner's reference sheets (`art/references/tanks/heavy_tracked_sheet.jpg`,
`light_wheeled_sheet.jpg`) they look crude: faceted wheels (8 sides), blocky turrets and hull
parts stuck into each other without bevels, cubes for sights and the sensor head. Their paint
is one flat side colour.

The owner wants them:

- **smoother and more realistic in shape, following the reference sheets, while keeping an
  eye on the polygon count**;
- **painted like real vehicles**: camouflage patterns, a unit number unique per unit, and
  small markings that make them look real;
- with **the side colour still decided by the game**, because colour is how players tell the
  sides apart;
- for **both the near and the far model**.

This replaces the "toy-like low-poly style" named in the tanks.py docstring.

## Goals

- Shapes: bevelled armour plates, round tyres and road wheels, hull and turret as continuous
  shapes, recognisable sub-parts (track links, mantlet, sights, mast head) instead of
  primitives; smooth normals where the real thing is curved, crisp edges where plates meet.
- Paint: a camouflage pattern in two or three tones of the side's colour, a per-unit number
  on the vehicle, small markings (stencils, panel lines, hatch rims) and edge wear.
- Side recognition at least as good as today at every zoom (the camo tones derive from the
  side's paint; the number and markings never swamp it).
- Near and far models both get the new shapes and paint; far within its own budget.

## Non-goals

- The buildings (`turret_gun`, `base_hq`, `workshop`) and the scrap. (Claude's call: the owner
  asked about the units; the toolkit and paint system can be applied to them later.)
- New unit kinds, gameplay changes, animation (track scrolling, wheel spin).
- A per-player choice of camo pattern or number font.

## Anti-goals (a failure even if it works)

- The side colour baked into a texture, or sides no longer readable at overview zoom.
- A photographic or noisy look that clashes with the painted world (board
  `art/boards/r2-B-gestileerd-warm_REFERENTIE.jpeg`). Camo reads as painted shapes, not noise.
- Normal maps or full-colour textures (two texture sets per side, repaint on every colour
  change).
- A triangle or texture budget blown on detail nobody sees at game zoom.
- Replicas of a real vehicle: original designs in the sheets' spirit.
- Breaking what the game relies on: node tree, pivots, muzzle positions, sizes, wrecks, mud.

## Constraints (unchanged contract)

- Node tree `hull > turret > gun > muzzle`, the same pivots near and far; far box within 5 % of
  near (`tests/tanks_kit.test.js`).
- Muzzle positions match `src/sim/rules.js` `muzzleForward` / `muzzleHeight` (within 0.15 m).
- Sizes per `tests/tanks_kit.test.js` SPEC (length, max width).
- One material per tank; `_PART` keeps today's meanings (new values may be added); occlusion
  baked per side of the turret ring; vertex colours still carry the baked AO and grime.
- The side colours come from `src/ui/sides.js` SIDES at runtime (`paint`, `fittings`,
  `accent`), applied in the tank shader in `src/render/tank_view.js`.
- Deterministic build (fixed seeds, sorted iteration).
- Built through `props.py` helpers (`Geo`, normal modes, AO bake, export).
- Work order per project memory: build at full detail on the laptop first; a later mobile pass
  may only cut what a phone screen cannot show.

## Approaches considered

Shapes:

- **A. Upgrade the scripted builder in tanks.py (chosen).** New building blocks on top of
  `props.py`. Keeps the pipeline, determinism, tests, side paint and buy pictures. Trade-off:
  organic shapes are harder in code, so the result is "technically crisp" rather than sculpted.
- B. Hand-model in Blender with `.blend` sources. Most freedom, but a new workflow with AO,
  `_PART` and pivots kept by hand, and the modelling work on the owner. Not chosen.
- C. High-poly bake to a normal map. Dropped: cost on mobile, and it does not fix silhouettes.

Paint:

- **A. A greyscale mask texture per unit, coloured by the game (chosen).** UVs on the model
  and one small mask texture whose channels mark camo zones, markings and wear; the shader
  turns zones into tones of the side's colours. Full control over the pattern, side colour
  stays runtime, a colour change in SIDES works at once.
- B. Procedural camo in the shader (object-space noise), no mask texture. Least UV work, but
  reads as noise rather than painted camo, little control over the shapes. Not chosen.
- C. Full-colour textures per side. Dropped: side colour locked in, double memory, repaint on
  every colour change.

## The how (decided)

### Shapes

1. **Toolkit** (in tanks.py, or props.py where other kits benefit):
   - `bevel_box` / `bevel_prism`: plates and boxes with one chamfer ring (≈4-8 cm), flat faces,
     a soft normal on the chamfer so edges catch light.
   - `loft`: hull and turret from a few cross-section rings joined into one closed shell,
     crisp edges via the normal mode per band.
   - `tyre` / `road_wheel`: 16-20 sides near, smoothed tread normals, recessed rim and hub,
     bolts on the outer face only; hidden back faces left out.
   - `track_run`: a belt with a link profile on the visible runs and round sprocket and idler;
     a plain belt in the far model.
   - Smooth normal modes for barrels, mast, antenna bases, domes.
   - **Every block emits UVs** (below), so the paint phase needs no geometry rework.
2. **Shape source:** the reference sheet wins for shape everywhere (heavy and light), except the
   contract items above (sizes, pivots, muzzles). For the light this means four evenly spaced
   wheels, a round mast with a box head, the sheet's turret and stowage shapes. Salvage and
   buggy have no sheet: today's description in the tanks.py docstring, in the same new style.
3. **Colour roles stay as today:** hull, turret and gun take the side paint (`_PART` 0, 2, 3);
   stowage and racks the fittings colour (4); the accent band and roof plate (6). Where a
   sheet shows a part in another colour (the light's olive weapon station), the side paint
   wins, because colour is the side recognition.
4. **Far models** get the same new shapes at lower segment counts (tyres ≈10 sides, plain
   track belt, no bolts or small fittings), the same pivots and a box within 5 %.

### Paint (mask texture, coloured at runtime)

5. **UVs:** one UV set (TEXCOORD_0) per model, unwrapped by the build script per part
   (box/planar projections for plates, cylindrical for barrels and wheels), packed into one
   atlas per kind. Texel density about even on the painted parts; tracks, tyres and metal may
   share a small corner. Near and far use their own UVs into the **same** mask, so they show the
   same pattern and the LOD swap stays invisible.
6. **Mask texture**, one per kind, 512 × 512 (Claude's call; a mobile pass may drop to 256
   where a phone cannot show the difference), a PNG next to the GLBs or embedded in them:
   - **R: camo zone**, three levels (base, second, third tone). Painted shapes (blotches or
     angular patches per kind), generated deterministically by the build script and scaled to
     the vehicle, not to the UV island, so seams line up where they show.
   - **G: markings**, 0.5 = none, darker = panel lines, hatch rims, stencils, a lighter value =
     painted markings (e.g. a tactical sign). Stays subtle: it must not compete with the side
     colour.
   - **B: wear**, edge wear and streaks; the shader lightens towards bare metal there.
   - **A: number plates**, marks the faces where the unit number is drawn (below). *Superseded
     (final review, 2026-12-10): the mask is opaque RGB, with no alpha; the plates come from
     TEXCOORD_1 alone (u >= 0 on a plate), because a decoder that premultiplies alpha (WebKit)
     would wipe RGB under alpha 0 and with it the camo, markings and wear on iPhone.*
7. **Camo tones from the side colour:** SIDES gains a `camo` entry per side, two extra tones
   derived from `paint` (e.g. a darker and a muted variant), checked by `tests/sides.test.js` so
   the two sides stay apart in hue and lightness (colour-blind players) at overview zoom. The
   shader picks paint / camo[0] / camo[1] by R on the painted parts; fittings and accent parts
   are untouched by the camo.
8. **Unit numbers, unique per unit:** a shared digit atlas (0-9, stencil style, one small
   texture for all kinds). The number plates are places on the model (turret sides and the
   hull's back; on the light and buggy the hull sides) with UVs that run across three digit
   slots. Each tank already has its own material, so the number goes in as a uniform
   (`uNumber`, three digits). Where it comes from: a readable per-side number derived from the
   unit in the sim (exact source left to the builder, see below), stable for the unit's life.
   Drawn in the side's accent or a light neutral, and kept small enough that it does not change
   how the side reads from afar.
9. **Shader** (`src/render/tank_view.js`): sample the mask on painted parts and mix camo tones,
   markings and wear over today's vertex-colour × side-paint result; draw digits where A marks
   a plate. Mud, bake, haze, selection outline and the wreck (burnt) look keep working on top:
   soot covers camo and numbers.
10. **Buy-button pictures** (`render_ui`): show the camo and markings in the neutral steel paint,
    no number.

### Budgets

Triangles near / far. Today: buggy 768 / 356, light 1312 / 476, heavy 2144 / 324,
salvage 1332 / 324; limits 3000 / 600 (buggy 1500 / 400).

New limits: **heavy 4500 / 800, light 4000 / 800, salvage 4000 / 800, buggy 2500 / 500.**
(Claude's call: far up by a third so it can carry the new shape without its old facets.)
`LIMITS` in tanks.py becomes per kind; `tests/tanks_kit.test.js` SPEC follows, and its checks
for "no textures" and the attribute list change to allow TEXCOORD_0 and the mask.

Textures: one 512² mask per kind (4 × 1 MB uncompressed RGBA on the GPU) plus one small
digit atlas.

### Process

11. **Order:** shapes first, unit by unit, heavy first. Then the paint system, heavy first.
12. **Owner review points (Claude's call):** after the heavy's new shape, and again after
    the heavy's paint. Each shows check renders next to the sheet and the old model, the game
    camera skirmish (both sides, near and far) and the model in Blender. Bevels, smoothing,
    camo style and marking strength are settled there before the rest follow.
13. **Checks:** check renders (`shots/tanks/<kind>_view1..6.png`, near/far, game camera
    skirmish at every zoom), triangle counts per kind, `node --test` for the tank and sides
    tests, and a look in the running game on laptop.
14. **Determinism:** rebuilding `feat/polish`'s tanks gave GLBs that differ from the committed
    ones. A run-twice byte compare on this machine (Blender 5.2.2) settles whether the commits
    were stale. A cause in tanks.py is fixed; a cause in shared props.py helpers is reported to
    the owner, not fixed here, as it would change every other kit.

## Left to the builder

- Bevel widths, segment counts and section shapes per part, within the budget.
- Camo pattern shape per kind (blotches, angular), within "painted, not noise"; to be shown at
  the heavy's paint review.
- The exact source of the unit number in the sim (e.g. a per-side counter at build time), as
  long as it is unique per side, stable for the unit's life and the same for every player in
  an online match.
- Mask embedded in the GLB or a separate PNG; how the loader reads it.
- Whether a helper goes in tanks.py or props.py.
- Which small parts (bolts, hinges) and markings are worth their cost at near zoom.
