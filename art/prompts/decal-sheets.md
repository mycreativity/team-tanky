# Prompts: decal sheets

For the owner, to generate with Gemini (the same tool as the art boards). Decals are images laid on top of the ground for details a repeating texture cannot carry: puddle outlines, moss in mud, pebble clusters, path edges, foam, track treads. Design: `docs/superpowers/specs/2026-12-01-hand-built-world-design.md` ("Ground textures", detail inventory). These are optional: the builder makes simpler stand-ins if they are not there.

## How to use

- Start every prompt in a new chat and **attach the reference board** `art/boards/r2-B-gestileerd-warm_REFERENTIE.jpeg`.
- Paste the **shared part** below, followed by the prompt for one sheet.
- Ask for a **square image**, as large as the tool allows (2048 × 2048 is ideal).
- After the sheet is good, send the **mask follow-up** (at the bottom) in the same chat, and save both images.
- Save as PNG in `art/decals/source/` with the file name given per sheet; the mask gets `_mask` added (for example `puddles.png` and `puddles_mask.png`).
- What makes a sheet unusable: light direction or cast shadows, perspective, decals touching each other or the image edge, a background that is not one flat colour, text or frames.

## Shared part (paste before every prompt)

```
Use the attached image only as a style reference: the same painted, stylised-realistic look, the same warm colour palette and the same brushwork.

Create a sheet of separate ground decals for a game, seen straight from above (orthographic top-down, no perspective).
Arrange them in a loose grid with clear empty space between them; no decal touches another or the edge of the image.
Background: one flat, pure magenta colour (#FF00FF) everywhere outside the decals, with no texture, gradient or shadow.
Painted, not photographed: visible brush strokes, no photographic noise.
Flat, even, neutral lighting: no light direction, no cast shadows, no sun highlights. Only the colour of the material itself.
The edges of each decal fade or break up naturally (ragged, soft or irregular), never a hard geometric outline.
No text, labels, frames or borders.
```

## 1. Puddles — `puddles.png`

```
Decals: six flat puddles of standing water as they lie in the mud in the reference, of different sizes and irregular, natural shapes (from a small round puddle to a long, branching one), each about 1 to 4 metres across.
The water itself is a flat, pale grey-blue (#8f9aa3), like a calm reflection of the sky, with no waves.
Around each puddle a narrow, darker, wet mud rim (#3e3328) that fades out into the magenta background.
```

## 2. Moss in mud — `mud_moss.png`

```
Decals: six patches of dull, mossy green growth (#5f6a35 to #6f7a40) as they lie inside the muddy low of the reference, of different sizes (0.5 to 3 metres) and irregular shapes, some compact, some broken into small islands.
Painted with short strokes; the edges break up into small specks.
```

## 3. Pebble clusters — `pebbles.png`

```
Decals: eight clusters of small dark pebbles and grit on a thin patch of ochre earth (#a98a5c), as scattered around the open ground in the reference.
Each cluster about 0.5 to 1.5 metres across; pebbles from fingertip to fist size, dark grey-brown (#4a4038) with lighter tops, denser in the middle and thinning out at the edge.
```

## 4. Path edges — `path_edge.png`

```
Decals: three horizontal strips, each a long edge where a worn dirt path (#b89a6c) meets grass (#8a8f45), as along the winding paths in the reference.
Each strip is about 4 times as wide as it is high. The path is at the bottom of the strip, the grass at the top, and the border between them is ragged, with grass tufts creeping into the path and bits of bare soil in the grass.
Each strip must continue seamlessly from its left end into its right end, so it can repeat along a path.
```

## 5. Grass meeting bare earth — `earth_edge.png`

```
Decals: three horizontal strips, each a ragged edge where grass (#8a8f45) breaks up into bare ochre earth (#a98a5c), as around the earth patches in the reference.
Each strip is about 4 times as wide as it is high: grass at the top, earth at the bottom, a wide, irregular transition with islands of grass in the earth and patches of earth in the grass, and a few longer, lighter grass tufts (#b0a85a) along the border.
Each strip must continue seamlessly from its left end into its right end.
```

## 6. Bare patches in grass — `bare_patches.png`

```
Decals: six irregular patches of bare, dry ochre earth (#a98a5c to #8b6d47) as they show through the grass in the reference, 3 to 15 metres across, with ragged edges that break up into grass-coloured strokes (#8a8f45) and specks; one or two with a few small pebbles; one with a darker damp spot.
```

## 7. Eroded earth face — `eroded_bank.png`

```
Decals: four patches of exposed, eroded soil as on the steep earth bank on the hill flank in the reference: darker brown soil (#6e5640 to #5a4634) with streaks running down, a few embedded grey stones (#7d7a74), grass overhanging the top edge, and loose crumbs at the bottom edge.
Each patch is wider than it is high, about 6 to 12 metres wide, as seen straight onto the slope.
```

## 8. Shore foam — `foam.png`

```
Decals: three horizontal strips of white sea foam on a flat dark blue-green water colour (#3f6f8f) instead of magenta, as the broken foam lines along the shore in the reference.
Each strip is about 6 times as wide as it is high and shows one broken line of foam with lacy holes and trailing streaks, slightly irregular in thickness.
Each strip must continue seamlessly from its left end into its right end.
```

## 9. Track tread — `track_tread.png`

```
Decals: two horizontal strips of a tank track imprint pressed into the ground, seen straight from above, as the tracks behind the tank in the reference.
Each strip shows one track band about 0.6 metres wide with a clear, regular pattern of cross ribs (one rib every 15 to 20 centimetres), the ribs darker and deeper, the ground between them lighter.
Strip 1: in dry earth (#8b6d47). Strip 2: in wet mud (#4a3c2e) with a little water standing between the ribs (#8f9aa3).
Each strip must continue seamlessly from its left end into its right end.
```

## Mask follow-up (send in the same chat after each sheet)

```
Now create the matching mask for exactly this sheet: the same image size and the same layout, in black and white only, where each decal is white, the background is black, and the soft or ragged edges of each decal fade from white to black in grey. It must line up pixel for pixel with the sheet. No colour.
```

For the foam sheet the mask shows the foam in white and the water in black.
