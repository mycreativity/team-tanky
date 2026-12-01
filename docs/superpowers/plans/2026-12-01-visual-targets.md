# Visual targets for the island

The art boards are the goal. This document lists what the reference image `art/boards/r2-B-gestileerd-warm_REFERENTIE.jpeg` actually shows, as numbered targets that the build plan and the stories refer to. A story that touches the look is done only when its targets hold in a screenshot placed next to the reference.

The reference is a generated painting. Its lighting cannot be computed exactly on a phone, so each target names what the viewer must see, and a technique that a OnePlus 7 can run. Where a target and the frame rate conflict, the frame rate wins and the owner is told which target was reduced.

Colours below were read from the reference. They are starting values; the comparison in the last story has the final say.

## Light and atmosphere

- **L1 Sun position.** The sun is low and on the far right. Shadows fall towards the lower left of the screen and are two to three times as long as the object is high (sun about 22 degrees above the horizon). Direction towards the sun, with the camera looking along -Z: `normalize(0.62, 0.40, -0.67)`.
- **L2 Warm light, cool shadow.** Sunlit surfaces are warm (`#ffe0b0` light). Shadows are not black: they are darker and slightly cooler, and you can still read the ground inside them. Shadowed grass is about `#3d4a2a`, sunlit grass about `#8a8f45`.
- **L3 Soft shadow edges.** Tree shadows have soft edges and merge into larger shadow shapes under a group of trees.
- **L4 Glare towards the sun.** The sea and the far ground towards the sun (upper right) wash out into a pale warm haze (`#d9d2bc`). Away from the sun the scene stays clear and saturated. Technique: haze colour and density depend on the view direction relative to the sun; no full-screen pass.
- **L5 Grounding.** Every tree and rock looks planted: the ground is darker right at its foot. Technique: a soft dark blob under each prop, written into the ground shading, or darkening baked into the lowest vertices of the model.
- **L6 Slight vignette.** The corners are a little darker. Technique: a fixed overlay on the page, not a render pass.

## Relief

- **R1 Rolling ground.** The land is never flat for long: gentle swells of 20 to 40 m across and up to about a metre high lie over the larger hills.
- **R2 Hills with soft shoulders.** Hills rise in rounded shapes with a clear lit side and a shadow side.
- **R3 Eroded banks.** On the flanks of hills the grass breaks open into short earth banks: a darker, steeper strip of bare soil a few metres long.
- **R4 Muddy lows.** Mud lies in the lowest places, visibly lower than the grass around it, with an irregular edge.

## Ground

- **G1 Patchwork, not carpet.** Grass is never one even colour. Within grassland, bare earth shows through in irregular patches of 3 to 20 m, and grass itself varies from yellow-olive (`#9a9548`) to deeper green (`#6f7d38`). Roughly a third of open land in the reference is bare earth.
- **G2 Earth.** Light tan to ochre (`#a98a5c` to `#8b6d47`), with small stones and a few darker damp spots.
- **G3 Worn trails.** Paths are lighter, flattened earth that winds over the hills, with soft, uneven edges where grass creeps in. They are not ribbons of constant width.
- **G4 Mud and puddles.** Mud is dark brown (`#5a4a3a`) and wet. Standing water in it is flat, has a sharp irregular outline and reflects the sky (`#8f9aa3`), with bright glints where it faces the sun.
- **G5 Slopes.** Moderate slopes show more bare earth than flat ground. Steep slopes show rock.
- **G6 Painted, not photographed.** Textures read as brushwork with visible shapes at the scale of a tank, without photographic noise. No visible repetition anywhere in the default view or the overview.

## Trees

- **T1 Clumped crowns.** Crowns are built from several chunky, irregular clumps of foliage with gaps between them, not from stacked cones and not from one smooth blob. Each clump has a lit top and a dark underside.
- **T2 Visible trunks.** Trunks are thin, dark (`#3a2c22`) and visible for a quarter to a third of the height. Some lean slightly.
- **T3 Two families.** Pointed pines with clumps in tiers, and broader pines with a rounded, open crown. At least three variants of the first and two of the second.
- **T4 Colour.** Foliage is dark green (`#2f4426`) with lit clumps towards `#4f6a34`. Every tree differs a little in hue and brightness.
- **T5 Groups.** Trees stand in groups of roughly 5 to 20 with irregular outlines, taller in the middle. Low bushes and a single young tree sit at the edge of a group. Between groups the land is open.
- **T6 Size.** 12 to 18 m high, which is about two tank lengths.

## Rocks

- **K1 Piled boulders.** A rock formation is a pile of several rounded, faceted boulders of different sizes leaning on each other, not one lump and not sharp crystals.
- **K2 Colour.** Cool grey (`#9a9690`) where lit, with warm highlights on top faces, and blue-grey (`#4c4f5a`) in shadow.
- **K3 Outcrops.** The largest formations are 8 to 10 m high and partly covered: grass runs up and over the top of the rock.
- **K4 Scattered stones.** Small stones lie around every formation and here and there in open ground.
- **K5 Rocks at the coast.** Some formations stand at the waterline, with single boulders in the shallow water and foam around them.

## Ground cover

- **C1 Low growth.** Open ground carries low bushes (1 to 2 m, same greens as the trees), singly and in small clusters, more of them near trees and rocks.
- **C2 Grass tufts.** Lighter, yellowish tufts of long grass break up grassland and the edges of earth patches.
- **C3 Pebbles.** Earth and paths carry small stones.
- **C4 Density.** Enough that in the default view no area of 20 by 20 m is empty of detail, and never in a regular pattern.

## Coast and sea

- **S1 Beach.** A narrow strip of sand (`#c2a77a`), darker and wet (`#6b5a45`) at the waterline. In places the grass or rock reaches the water without a beach.
- **S2 Surf.** Several broken white lines of foam run parallel to the shore and move slowly towards it. Foam also wraps around rocks in the water.
- **S3 Water colour.** Deep water is a muted blue (`#3f6f8f`), turning greener and lighter in the shallows (`#5f9a9a`). The seabed shows through in the first metres.
- **S4 Wave texture.** The whole sea has a fine, directional wave pattern, not a flat colour.
- **S5 Sun on the water.** Towards the sun the water sparkles and then washes out into the glare of L4.

## Tank and tracks

- **P1 Tracks as two ribbed bands.** Each track is a band with a clear cross-rib pattern. Two bands, parallel, with untouched ground between them.
- **P2 Wet tracks.** In mud the tracks are darker than the mud, with water in the ruts that glints in the sun.
- **P3 Churned ground.** Where the tank turns, the ground is torn up more widely.
- **P4 Spray.** While driving, mud or dust is thrown up behind the tracks: brown clods and spray in mud, a light dust cloud on dry earth.
- **P5 Tank shadow.** The tank casts a long shadow like everything else and sits on the ground without floating.

## What to avoid

- Trees as cones, spheres or stacked discs.
- Rocks as single stretched spheres or cubes.
- Even green ground with a tiled texture.
- Hard black shadows, or no shadows.
- A flat, single-colour sea with a hard edge against the land.
- Any straight line or 120-degree corner in relief, ground colour, shoreline or tree placement that gives away the hexes.
