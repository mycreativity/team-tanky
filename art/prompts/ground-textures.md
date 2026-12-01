# Prompts: ground textures

For the owner, to generate with Gemini (the same tool as the art boards). The textures are the painted ground of the island (design: `docs/superpowers/specs/2026-12-01-hand-built-world-design.md`, targets G1 to G6 in `docs/superpowers/plans/2026-12-01-visual-targets.md`).

## How to use

- Start every prompt in a new chat and **attach the reference board** `art/boards/r2-B-gestileerd-warm_REFERENTIE.jpeg`, so the style matches.
- Paste the **shared part** below, followed by the prompt for one texture.
- Ask for a **square image**, as large as the tool allows (2048 × 2048 is ideal, 1024 × 1024 is fine).
- Save as PNG in `art/textures/source/` with the file name given per texture (for example `grass.png`). Do not crop or edit; the builder makes them seamless if needed.
- Generate **two or three variants** per texture and keep the best one. Variants are welcome as `grass_2.png` and so on; the game can use them to break up repetition.
- What makes a texture unusable: visible light direction or cast shadows, a perspective view, large single features (one big rock, one big puddle) that would repeat visibly, darker or lighter edges, text or frames.

## Shared part (paste before every prompt)

```
Use the attached image only as a style reference: the same painted, stylised-realistic look, the same warm colour palette and the same brushwork.

Create a square, seamless, tileable ground texture, seen straight from above (orthographic top-down, no perspective, no horizon).
It covers a patch of ground about 8 by 8 metres.
Painted, not photographed: visible brush strokes and painted shapes at the scale of hand-sized to foot-sized details, no photographic noise, no blur.
Flat, even, neutral lighting: no light direction, no cast shadows, no highlights from a sun, no vignette, no gradient across the image. Only the colour of the ground itself.
Evenly detailed over the whole image, with no single feature that stands out, so it can repeat many times without the repetition being noticed.
The left and right edges and the top and bottom edges must continue into each other seamlessly.
No objects, plants taller than a few centimetres, text, frames or borders.
```

## 1. Grass — `grass.png`

```
Ground type: grassland of short meadow grass, as on the hills in the reference.
Painted with short directional brush strokes that suggest blades of grass, all leaning roughly the same way.
Colour varies in soft, irregular patches from warm yellow-olive (#9a9548) to deeper green (#6f7d38), with a few slightly lighter, sun-dried strokes.
Here and there a tiny glimpse of ochre soil between the strokes, at most a few percent of the area.
```

## 2. Dry grass — `grass_dry.png`

```
Ground type: dry, sparse, sun-bleached grass on poor soil, as on the higher, sunny parts of the reference.
Short directional brush strokes like the grass texture, but more yellow and ochre (#a89a55 to #b5a060) with olive-green strokes in between.
More soil shows through between the strokes than in lush grass: about a fifth of the area is light ochre earth (#a98a5c).
```

## 3. Bare earth — `earth.png`

```
Ground type: bare, dry earth where the grass has gone, as in the open patches of the reference.
Light tan to ochre (#a98a5c to #8b6d47), painted in soft, broad strokes with subtle variation.
Scattered small dark pebbles and grit, each only a few centimetres, spread evenly and sparsely.
A few slightly darker, damp-looking spots, small and soft-edged.
No grass.
```

## 4. Worn path — `path.png`

```
Ground type: a flattened, worn dirt track that people and vehicles use, as on the winding paths in the reference.
Lighter and smoother than bare earth: pale tan (#b89a6c to #a3845a), compacted, with faint shallow ruts and scuffs running in one direction (top to bottom of the image).
A few tiny pebbles. No grass.
```

## 5. Mud — `mud.png`

```
Ground type: wet, soft, churned mud in a low, muddy area, as in the muddy low in the reference.
Dark brown (#5a4a3a to #4a3c2e), glossy and wet-looking, with soft painted swirls and lumps of churned mud.
Small, scattered patches of dull mossy green (#5f6a35), soft-edged, covering about a tenth of the area.
No standing water and no puddles (puddles are added separately in the game).
```

## 6. Sand — `sand.png`

```
Ground type: dry beach sand above the waterline, as on the beaches in the reference.
Warm light sand (#c2a77a to #b39a6e), painted with very soft, fine strokes and faint wind ripples.
A few tiny shell fragments or pebbles, very sparse.
```

## 7. Wet sand — `sand_wet.png`

```
Ground type: wet, packed sand at the waterline, where the waves have just pulled back, as along the shore in the reference.
Dark, damp brown (#6b5a45 to #7d6a50), smooth and slightly glossy, with soft streaks left by retreating water running in one direction (top to bottom of the image).
No foam and no water.
```

## 8. Rock face — `rock.png`

```
Ground type: a steep face of weathered granite, as on the rock formations and cliffs in the reference.
Cool grey (#9a9690) with warmer grey-beige areas (#a89c86), painted in large, simple, faceted planes like the stylised rocks in the reference, with dark thin cracks between them.
A little dry moss or lichen in cracks, very sparse.
Remember: flat, even lighting, no shadows; the planes differ only slightly in colour.
```

## Optional follow-up for each texture: height map

After a texture is good, ask in the same chat:

```
Now create the matching height map for exactly this texture: the same image size and the same layout, in greyscale, where white is the highest point and black the lowest. It must line up pixel for pixel with the texture and stay seamless. No colour.
```

The game uses height maps to blend ground types naturally (grass growing over earth at the high points first, mud filling the low points).
