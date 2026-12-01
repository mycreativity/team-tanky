# Design: a hand-built world that looks like the art board

Date: 1 December 2026. Replaces the "landscape from a seed" part of step 1 (`2026-11-30-eiland-wereld-design.md`). The destruction design (`2026-12-01-destruction-design.md`) still applies and is taken into account here.

## Why

The owner does not need a landscape that a generator invents from a seed. They want a world that is beautifully built from reusable parts and that looks like the art board: "everything must look the way it does on the art boards". The level itself may differ from the board: a hill does not have to be in the same place, but it has to look exactly the same. They stressed: pay attention to the details.

The reference is `art/boards/r2-B-gestileerd-warm_REFERENTIE.jpeg`. `art/LOOK_AND_FEEL.md` and `docs/superpowers/plans/2026-12-01-visual-targets.md` (L1 to P5) describe it.

## Decisions taken by the owner

- **The world is hand-built, not generated.** No seed generator for the landscape.
- **The builder (Claude) builds the levels, with Blender scripts.** A level is a script that shapes the ground and places parts from a reusable kit.
- **Every element must look like the board; the layout may differ.** Hills, rock formations, trees, bushes, mud, puddles, paths, coast, sea, ground and light must look like their counterpart on the board. Where they stand is free.
- **Hand-placed shapes, rule-filled small detail.** Everything you recognise as a shape is placed deliberately by the level script: hills, earth banks, muddy lows, paths, coast, tree groups, rock formations. Inside those, the script fills in the small things by fixed rules: grass tufts, pebbles, loose stones, small bushes, bare patches in the grass. The rules are deterministic, so running the script again gives the same result; nothing is an invented landscape.
- **Base sites that fit the factions.** One end of the island has a bay with deep water for the fleet's harbour; the other end has a rock massif for the mountain faction's fort. In this step both sites stay empty (no buildings). Fairness is measured in travel times, routes and cover, not by mirrored terrain.
- **Review moments.** The builder checks every kit part against its board crop itself. The owner reviews at three moments: (a) the first set of kit parts (trees, rocks, muddy low, hill with earth bank), (b) the ground with the owner's textures, (c) the first complete island. Work that builds on a moment waits for the owner's verdict on it.
- **Beauty first, phones later (decided 1 December 2026).** First a detailed, faithful version that runs smoothly on the owner's Mac in the browser, without holding back for phones. Only when the owner is happy with the look is it made to run on the phones (OnePlus 7, iPhone 16), as a separate phase. To keep that second phase possible, every expensive effect is a switchable quality layer, and its cost is measured and written down as it is added.
- **Lighting approach C:** the light on the ground is baked in Blender in advance (soft hill and cliff shadows, sky light, dark corners). Trees, rocks, bushes and the tank get live sun shadows. Reason: baked light gives the painted look that live light cannot compute cheaply, and it stays usable on phones later; keeping the props out of the bake keeps permanent destruction correct (a fallen tree takes its shadow with it).

## Goals

- A screenshot in the default view (about 130 m wide, camera as now), placed next to the board, shows the same world: the same kinds of shapes, light, colours, proportions and richness of detail. For every element in the detail inventory below, an in-game crop placed next to the board crop of that element is recognisably the same thing in the same style.
- Every part of the kit is made once, checked against its board crop, and then reused many times without looking repeated.
- The first level is a playable island with two base sites at the ends (a bay and a rock massif), at least two routes between them, and fair travel times, routes and cover for both sides.
- Phase 1 (beauty): smooth (around 60 frames per second) in Chrome on the owner's Mac in the default view, also while panning and zooming. Detail and faithfulness come first.
- Phase 2 (phones, after the owner approves the look): at least 30 frames per second on the OnePlus 7 and the iPhone 16. Effects are scaled down or switched off per quality layer; the owner is told which details were reduced.
- Everything destruction (step 2) needs stays possible: trees and rocks are separate, breakable objects; the ground can still receive craters, tracks and scorch marks; nothing about a prop is baked into the ground.

## Quality layers

Every effect that costs real frame time (screen effects, shadow resolution, density of small detail, texture sizes, sea detail, the far LOD distance) is a quality layer with an on/off switch or a level, chosen at start-up and visible in `?debug`. Phase 1 runs everything at the highest level. The builder keeps a short cost log (what each layer costs on the Mac), so phase 2 starts with numbers instead of guesses.

## Not in this design

Multiple levels (the kit makes more levels cheap later, but this design delivers one), a level editor for the owner, sight, combat, bases as buildings, the real tank models, multiplayer.

## What it must not become

- A world that is "in the style of" but where elements visibly differ from the board (cones for trees, blobs for rocks, flat colour for ground, a flat sea).
- A world where a repeated part is recognisable as the same copy.
- Baked light that contradicts destruction: no baked tree or rock shadows on the ground.
- A beautiful world built in a way that can never be brought to a phone (for example, depending on an effect that has no cheaper fallback).
- Any trace of a grid: no hexagons, no straight lines or 120-degree corners in relief, ground or coast.

## Approaches considered

- **A. Blender bakes everything** (terrain and props, all shadows). Closest to the painting, but large files, and it breaks permanent destruction: a fallen tree leaves its baked shadow behind and a crater does not fit into baked ground. Rejected by the owner.
- **B. Blender makes only the parts; the game computes all light live.** Simple and destruction-friendly, but the soft indirect light and dark corners that make the board look painted are missing. This is roughly where the current build stands. Rejected: it cannot reach the board.
- **C. Bake the ground light, live shadows for props (chosen by the owner).** See "Decisions" above. The price is tuning rounds so that baked ground light and live prop light match.

## How the world is built

### The kit

The kit is a set of parts made by Blender scripts. Every part has a board crop it is checked against (see "Detail inventory"). Two kinds:

1. **Landforms**, which become part of the ground: a stamp of height plus ground paint (which ground type where), and optionally props that belong to it. Examples: rolling hill with soft shoulder, hill flank with eroded earth bank, muddy low with puddles and a mossy green edge, worn path segment, beach strip with wet edge, grassy coast slope down to the water, cliff wall. Landforms are combined in the ground (height and paint are blended where stamps overlap), so the result is one continuous surface without seams.
2. **Props**, which stay separate objects: pines in both families, bushes, rock formations, loose boulders, stones and pebbles, grass tufts, coastal rocks in the water. Props are instanced, cast live shadows and can break in step 2. The existing Blender models (`tools/blender/make_props.py`) are the starting point; they are reworked until they pass their crop check.

### The level

A level is a Blender script that places landforms and props. It exports a level folder that the game loads:

- a height map of the whole island;
- a ground paint map (how much grass, dry grass, earth, path, mud, sand, wet sand, rock at every point);
- the baked ground light (see below);
- a prop list (kind, position, rotation, scale, tint, and a stable id per prop);
- level data the rules need: the two base sites and the level's name.

The level is a set of plain data files, so it can be saved, loaded, sent to another player later, and rebuilt by running the script again. The same script always gives the same files.

### Baked ground light

Blender renders, for the ground only, the light that is too expensive to compute live: the sun's soft shadows from hills, cliffs and landforms, the sky light, and the darkening in hollows and creases. It is stored as a texture over the island. Props are not part of this bake.

What is baked is **visibility, not finished light** (research, recommendation 1): per point of ground, how much of the sun it sees (soft hill and cliff shadows), how much of the sky it sees (darker in hollows and creases), and how high above the ground the sun ray clears the terrain. The game computes the sun's angle on the ground live from the height (so a crater later gets a lit and a shadow side) and combines baked and live shadow with a minimum, so a prop shadow inside a hill shadow does not darken twice. Warm light and cool shadow (L2) come from a warm sun term and a cool sky term. The terrain itself does not cast into the live shadow map; the bake carries its shadows. When the ground changes later (craters), the visibility is recomputed for that small area in the game.

Props are darkened per vertex when they stand below the height where the sun clears the terrain, so a pine at the edge of a hill shadow has its trunk in the shade and its crown in the sun. In their vertex colours props carry only direction-free shading (darkness inside crowns and between boulders, darker undersides and feet); the sun's direction is computed live, because a baked sun side would rotate with each randomly rotated copy.

Contact darkening at the foot of props (target L5) is a live effect tied to the prop, so it disappears when the prop is destroyed.

### Ground textures

The ground is painted, not photographed (target G6): seamless textures for each ground type, mixed by the paint map with height-based blending (grass grows over earth at the high points first, mud fills the low points), plus a large macro colour map over the whole island and a cheap anti-tiling trick, so no repetition shows. After the landforms are stamped, the level script runs one pass over the whole island that adds wear, run-off and earth where slopes and paths ask for it (as Anno 117 does after placing its island parts), so the stamps stop looking like stamps. Decals (images laid on the ground) add details that textures cannot: path edges, puddle outlines, mossy edges in mud, pebble clusters, eroded bank faces. Tracks, craters and scorch marks (later steps) are written into the ground the same way.

### The sea and the coast

The sea is a shader surface with the board's colours and wave pattern; foam lines run parallel to the shore along the actual waterline of the level, read from a distance-to-shore map that the level script bakes; foam around rocks in the water belongs to the rock, so it disappears when the rock is destroyed; the shallow water shows the seabed; towards the sun it sparkles and washes out into the haze (S1 to S5, L4).

### Drawing at constant cost

Techniques from the research note `docs/research/2026-12-01-how-games-solve-our-challenges.md`, chosen so the frame rate does not drop as the island gets ruined:

- **Ground mesh:** one camera-following grid, raised in the vertex shader from the height map (plus, in step 2, a finer crater map), instead of meshes built per chunk. The height map for navigation can stay coarser than the picture.
- **Damage maps** (step 2): tracks, craters and scorch marks are written into maps held in JavaScript and uploaded to the graphics card in small patches, so they survive the browser losing the graphics context and cost the same after one hit or ten thousand.
- **Props:** instanced per shape, so stripping clumps, felling trees and breaking rocks are cheap edits; opaque clump geometry for trees, no transparent cards.
- **Shadow map:** updated only when the view window moves past a coarse step or a prop changes; moving tanks get their own small shadow map.
- **Small detail** (tufts, pebbles): instanced, only near the camera.

### Navigation and rules

The tank keeps driving freely over a fine navigation grid, now derived from the level: height map (water, steep slopes), ground paint (rock is closed, speed follows the ground: path, grass, sand, mud) and the prop list (trees and rock formations are closed; bushes and loose stones are not). The hex map, the hex-based generator and the hex blend are no longer used by the game.

A level check (a test per level) proves on the navigation grid: both base sites have a drivable, empty area where the tanks start, they are connected, there are at least two clearly different routes, and the travel times from each base to the middle differ by at most a factor 1.25. The bay site keeps deep water next to the shore for the later harbour; the rock-massif site keeps the massif for the later fort.

## Detail inventory (from the board)

This is the checklist each kit part and each level is held against. The builder cuts a crop per item from the board and keeps them in `art/crops/`; the in-game check places an in-game crop next to it.

**Light and air**
- Low warm sun from the far right; long shadows to the lower left (L1); warm lit surfaces, cool readable shadows (L2).
- Tree shadows are dappled: the gaps between crown clumps show in the shadow; under groups they merge (L3).
- Pale warm haze towards the sun in the upper right, over sea and far land (L4); clear and saturated elsewhere.
- Slight vignette (L6).
- The board also shows depth-of-field blur at the top and bottom edge (tilt-shift). In phase 1 this is a screen effect; on phones it may have to go (see "Honest limits").

**Relief**
- Rolling ground everywhere, never flat for long (R1); hills with rounded shoulders, a lit side and a shadow side (R2).
- Eroded banks: dark, steeper strips of exposed soil and rock on hill flanks, a few metres long (R3).
- Mud in the lowest places, visibly lower than the grass around it (R4).

**Ground**
- Grass is painted with visible directional brush strokes, varying from yellow-olive to deeper green; ochre dry patches (G1).
- Bare earth shows through in irregular patches of 3 to 20 m; light tan to ochre; small dark stones scattered on it (G2, C3).
- Paths: lighter, worn, winding, soft uneven edges where grass creeps in (G3).
- Mud: dark brown, wet, with flat puddles that reflect the sky and glint towards the sun; patches of mossy green inside the mud; a darker wet rim (G4).
- Longer, lighter grass tufts at the edges of earth patches and along paths (C2).
- Slopes show more earth; steep faces show rock (G5).

**Trees**
- Two families: tall slender pines with an open, clumped crown high on a bare trunk (stand at the coast and on ridges), and dense, bushy conifers with clumped dark crowns down to low on the trunk (in groups) (T3).
- Crowns are built from chunky irregular clumps, lit on top, very dark underneath, ragged silhouette (T1); trunks thin and dark, visible (T2); colours very dark green with lit clumps towards olive (T4).
- Groups of 5 to 20, taller in the middle, bushes and a young tree at the edge (T5); 12 to 18 m (T6).

**Rocks**
- Formations are piles of large rounded granite boulders with soft facets and deep cracks between them (K1).
- In the sun the tops are pale, warm grey to almost beige; the shadow sides are blue-grey (K2).
- The largest outcrops are 8 to 10 m and partly overgrown: grass runs over their top (K3).
- Small boulders and stones lie around every formation (K4); some formations stand at the waterline with boulders in the water and foam around them (K5).

**Bushes and small things**
- Low dense dark bushes, 1 to 2 m, singly and in clusters, more near trees and rocks (C1).
- Enough small detail that no 20 by 20 m area in the default view is empty (C4).

**Coast and sea**
- Narrow beach, darker and wet at the waterline (S1); in places grass or rock reaches the water.
- Several broken white foam lines parallel to the shore (S2); muted blue deep water, greener in the shallows, seabed visible near the shore (S3); fine directional wave pattern (S4); sparkle towards the sun (S5).

**Tank and tracks** (P1 to P5) stay as in the step-1 design and the plan; they are not part of this design's kit but must fit into its ground.

## Inputs needed from the owner

The builder writes the prompts and says exactly what is needed; the owner generates the images with the same tool as the art boards (Gemini), using the reference board as the style anchor.

1. **Ground textures** (most important): seamless, top-down, painted, in the board's style, for grass, dry grass, bare earth, worn path, mud, sand, wet sand and rock face. Prompts go in `art/prompts/ground-textures.md`. The builder makes them tileable (`tools/blender/make_tileable.py`) if they are not.
2. **Close-up reference sheets** for the parts that are hardest to model from the board alone: a pine of each family seen from the game camera angle and from the side, a rock formation, a bush, a muddy low with puddles, an eroded bank. These give the builder shapes and colours to match; they are not used in the game.
3. **Decal sheets**: puddle outlines, mossy mud edges, pebble clusters, path edges, foam patterns. Optional; the builder can make simpler versions itself.
4. **The final say on the look** at the three review moments (see "Decisions").
5. **Frame rates** from both phones in phase 2, when the builder asks (with `?debug`).

If an input is not there yet, the builder continues with a generated stand-in and replaces it when the input arrives.

## Honest limits

- The board is a generated painting. Pixel-exact equality is not possible; the target is that each element is recognisably the same thing in the same style when placed side by side.
- Screen effects that make the board look like a photograph of a miniature (tilt-shift blur at top and bottom, soft contact shadows between objects, a gentle glow towards the sun) are allowed in phase 1 as quality layers. On phones some will likely have to go; the haze and baked shading then carry part of the look.
- The soft light inside tree crowns and between rocks is approximated with baked vertex colours; it will be close, not equal.
- Phone memory limits how sharp the baked ground light can be over the whole island; the sharpness comes from the textures and decals, the bake carries the soft light.

## Consequences for existing work

- Kept: camera, page and gestures (story 8), the navigation grid and the driving tank (story 6, adapted to read the level), the Blender model script (story 9, reworked against crops), the tests for these, and the sun shadow mask idea from story 8 (replaced by the Blender bake).
- No longer used by the game: the hex map, the hex route check, the generator, the hex blend of height and ground (stories 2 to 5 and 7). Whether that code is deleted or kept for a later idea is the builder's call; dead code is not left wired into the game.
- Story 10 (scatter from the hex map) is replaced by placement in the level script; its open review findings lapse.
- Stories 11 to 17 on GitHub are rewritten for this design after the owner approves it, with their consent before anything on GitHub changes.

## Left to the builder

File formats and resolutions of the level files (generous in phase 1, but each with a smaller fallback for phase 2), how landform stamps are blended, how the bake is set up in Blender, the island's exact size and shape (roughly a kilometre long, as in the step-1 design), the number of variants per kit part, the order of the work, and how the in-game crop checks are automated.
