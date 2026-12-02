# Prompts: reference sheets

For the owner, to generate with Gemini (the same tool as the art boards). These sheets are construction drawings for the builder: they show the shapes, proportions and colours that the Blender kit parts must match. They are not used in the game. Design: `docs/superpowers/specs/2026-12-01-hand-built-world-design.md` (detail inventory). Targets: `docs/superpowers/plans/2026-12-01-visual-targets.md`.

## How to use

- Start every prompt in a new chat and **attach the reference board** `art/boards/r2-B-gestileerd-warm_REFERENTIE.jpeg`.
- Paste the **shared part** below, followed by the prompt for one sheet.
- Ask for a **wide image** (16:9), as large as the tool allows.
- Save as PNG in `art/reference-sheets/` with the file name given per sheet.
- Make two variants per sheet and keep both if they differ in a useful way (`pine_tall_2.png`).
- What makes a sheet less useful: a different style from the board (cartoon, photo, fantasy), objects cut off at the image edge, views that do not show the same object, text or labels.

## Shared part (paste before every prompt)

```
Use the attached image as the style and colour reference: the same stylised-realistic, painted look, the same simplified faceted shapes, the same warm low sun and the same colours. The new image must look like it comes from the same game.

Create a reference sheet for a 3D artist: the same object shown several times side by side on one wide image, on a plain, light neutral grey background, evenly spaced, nothing cut off at the edges.
Lighting: a low, warm sun from the right, about 22 degrees above the horizon, as in the reference, with soft cool shadows; the object casts its shadow onto a small patch of ground under it.
For scale, put a small simple dark-green tank of 7 metres long next to the first view only.
No text, no labels, no arrows, no frames.
```

## 1. Tall coastal pine — `pine_tall.png`

```
Object: the tall, slender pine of the reference that stands on the coast and on ridges (top right of the reference).
About 16 metres high. A long, bare, thin dark-brown trunk (#3a2c22), slightly curved, visible for about half the height.
An open crown high on the trunk made of separate chunky, irregular clumps of dark needles (#2f4426, lit clumps towards #4f6a34), with clear gaps between the clumps where the sky shows through; the clumps are wider than they are thick, flat on top, very dark underneath.
Show it four times: (1) from the game camera, looking down at about 50 degrees from above, (2) from the side, (3) straight from above, (4) a group of three of these pines of different heights, from the game camera.
```

## 2. Dense conifer — `pine_dense.png`

```
Object: the dense, bushy conifer that stands in groups in the reference (bottom and middle of the reference).
About 14 metres high. A dark, chunky, conical-to-rounded crown that reaches low down the trunk, built from many irregular clumps of dark needles (#2f4426, lit clumps towards #4f6a34), with a ragged silhouette; small gaps between clumps; the lower trunk (#3a2c22) is visible for a quarter of the height.
Show it four times: (1) from the game camera, looking down at about 50 degrees from above, (2) from the side, (3) straight from above, (4) a tight group of eight to twelve of these trees with a few low bushes at the edge, taller in the middle, from the game camera.
```

## 3. Bush — `bush.png`

```
Object: the low, dense, dark bush of the reference that grows singly and in small clusters near trees and rocks.
1 to 2 metres high and up to 3 metres wide, rounded, made of chunky clumps of dark green leaves (#51682f, darker underneath), slightly irregular outline.
Show it four times: (1) a single bush from the game camera at about 50 degrees from above, (2) from the side, (3) a cluster of three to five bushes of different sizes from the game camera, (4) the same cluster straight from above.
```

## 4. Rock formation — `rock_formation.png`

```
Object: the large granite rock formation of the reference (left and centre of the reference).
A pile of five to nine large, rounded, softly faceted granite boulders of different sizes leaning on each other, with deep dark cracks between them, about 8 metres high and 14 metres wide.
In the sun the tops are pale warm grey to almost beige (#a89c86), the sides cool grey (#9a9690), the shadow sides blue-grey (#4c4f5a).
Grass grows over part of the top, and a few small boulders and stones lie around the foot; a darker band of ground right at the foot.
Show it three times: (1) from the game camera at about 50 degrees from above, (2) from the side, (3) a smaller variant of four boulders from the game camera.
```

## 5. Rocks at the coast — `rock_coast.png`

```
Object: a granite rock formation standing at the waterline, as on the right side of the reference.
The same rounded, faceted granite boulders as the large formation, partly in shallow blue-green water, with two or three single boulders in the water a few metres from the shore; white foam wraps around every rock in the water; a narrow strip of sand next to it.
Show it twice: (1) from the game camera at about 50 degrees from above, (2) straight from above.
```

## 6. Muddy low with puddles — `mud_low.png`

```
Object: a muddy low in a grassy field, as in the centre-left of the reference, about 30 by 20 metres.
The mud lies visibly lower than the grass around it, with an irregular edge. Dark brown wet mud (#5a4a3a), several flat puddles of standing water with sharp irregular outlines that reflect the pale sky (#8f9aa3) and glint where they face the sun, patches of dull mossy green inside the mud, a darker wet rim where mud meets grass, a few small stones.
Show it twice: (1) from the game camera at about 50 degrees from above, with the low sun from the right, (2) straight from above.
```

## 7. Hill with eroded earth bank — `hill_bank.png`

```
Object: a rounded grassy hill, about 40 metres across and 6 metres high, with soft shoulders and a clear lit side and shadow side, as on the hills in the reference.
On its flank the grass breaks open into a short eroded earth bank: a darker, steeper strip of exposed brown soil and a little grey rock, a few metres high and about 10 metres long, with grass overhanging its top edge and loose earth and stones at its foot.
A worn dirt path winds over the hill past the bank, lighter and flattened, with soft uneven edges where grass creeps in.
Show it twice: (1) from the game camera at about 50 degrees from above, (2) from the side.
```

## 8. Ground details — `ground_details.png`

```
Object: a sheet of small ground details as they appear in the reference, each shown as a separate small patch, arranged in a grid, all from the game camera at about 50 degrees from above:
a clump of longer, lighter yellowish grass tufts; a scatter of small dark pebbles on ochre earth; three loose stones of 0.3 to 0.8 metres; the edge where grass meets bare earth, with grass creeping in; the edge of a dirt path; a small single puddle in mud; a patch of dry ochre grass among green grass.
```

## 9. Coast strip — `coast_strip.png`

```
Object: a stretch of coast as in the top left of the reference, about 60 metres long.
Grass slopes gently down to a narrow sand beach (#c2a77a), darker and wet at the waterline (#6b5a45); several broken white foam lines run parallel to the shore in the water; deep water is muted blue (#3f6f8f), greener and lighter in the shallows (#5f9a9a), the sandy seabed visible in the first metres; a fine directional wave pattern over the water.
Show it twice: (1) from the game camera at about 50 degrees from above, (2) a variant where grass and rock reach the water with no beach.
```

## 10. Fisherman's hut — `hut_fisher.png` (added 2 December 2026)

```
Object: an old, weathered, half-broken fisherman's hut standing at the shore of a small bay, in the style of the reference: a small single-room hut of grey-brown planks (#6e6252 to #8a7d68) on low stone footings, a sagging pitched roof of dark weathered boards with a few holes and one corner fallen in, a crooked door hanging open, a small window with a broken shutter, a few loose planks and a coil of rope and an old crate beside it, grass growing against the walls. Period: early-to-mid 20th century, matching the tanks; not medieval, not fantasy, not cartoon.
Show it four times: (1) from the game camera at about 50 degrees from above, (2) from the front, (3) from the side, (4) straight from above.
```

## 11. Rock massif — `rock_massif.png` (added 2 December 2026)

```
Object: a large granite rock massif as on the top left and right of the reference: one big fused mass about 25 metres wide and 12 metres high, rounded and weathered like a granite tor, built from a few huge rounded masses pressed together with deep dark vertical clefts between them and stepped shoulders, a few large boulders fallen at its foot. In the sun the tops are pale warm grey to beige (#a89c86), the sides cool grey (#9a9690), the clefts and shadow sides deep blue-grey (#4c4f5a). Grass only as a thin dark olive skin on flat ledges and the top (#4f5a2c to #66733a), never bright green, never covering whole rocks.
Show it three times: (1) from the game camera at about 50 degrees from above, (2) from the side, (3) a smaller variant about 12 metres wide.
```

## 12. Woodcutter's hut — `hut_woodcutter.png` (added 2 December 2026)

```
Object: a small, old woodcutter's hut standing in a clearing among dense dark conifers, in the style of the reference: a single-room log cabin or plank shed (#6e6252 to #8a7d68, weathered grey-brown) on a low stone footing, with a small lean-to roof on one side sheltering a neatly stacked woodpile of split logs (warm pale cut ends), a mossy dark-board roof slightly sagging, a small chimney of rough stones, a chopping block with an axe in it, a few cut logs, stumps and wood chips around it, grass and ferns growing against the walls. Period: early-to-mid 20th century, matching the tanks; not medieval, not fantasy, not cartoon. It must look clearly different from a fisherman's hut (no nets, no boat, no rope).
Show it four times: (1) from the game camera at about 50 degrees from above, (2) from the front, (3) from the side, (4) straight from above.
```
