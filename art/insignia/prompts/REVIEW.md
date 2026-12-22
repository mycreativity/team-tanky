# Prompt review: insignia concept (#328)

## stencil-sheet, patch-sheet
Call: 3:1 is not offered; 21:9 at 1K (1584 x 672), 3 refs (art/brand-v2/img/sticker-cut-10, -7, -25: wolf, skull, dragon).
Prediction: three square cells on flat green, magenta gutters. Stencil: flat 2-3 colour shapes, charcoal/bone/accent, chipped edges, no white border. Patch: silhouette-cut patches with dark olive merrowed edge, satin stitch texture, muted palette.
Risks guarded: green background keyed out later, so no green in the subjects (palette named, olive is dark and desaturated, so the key at pure #00FF00 is safe); refs carry the white border and gloss, so "take only subject and pose"; patches tend to grow text on a banner, so the exclusion line; magenta never used inside a cell.

## patch-pilot (#329)
Call: 21:9 1K, 1 ref (img/raw/patch-sheet.png, style only). 10 cells 5x2, ~300 px each, one per tier spread (wolf..cerberus).
Prediction: ten silhouette-cut patches, bolder and higher contrast than the concept, accent thread per cell, edge by tier (charcoal, black, silver, gold).
Risks guarded: the concept read too olive on woodland/desert, so "avoid green or olive thread" and bone white + accent used generously; style ref may pull its wolf/skull/dragon subjects, so "only its embroidery look"; medal ribbon and helmet may grow text or national stripes, so "no national symbols"; green key: no green thread.

## stencil-pilot (#329)
Call: 21:9 1K, 1 ref (img/raw/patch-pilot.png, subject/pose/colour per cell). Prediction: the same ten silhouettes as flat 2-4 colour stencils, weathered, no border. Risks: the model keeps the thread texture (told not to); the medal ribbon there is striped (fixed in the list for the final sheet).

## patch-pilot-2, stencil-pilot-2 (#329)
Owner (2026-12-20): pilot 1 too playful; no animals in gear, no loose tracks, no dogs, no white rims; more realistic. Changes: list subjects realistic; prompt asks real elite unit patches, natural anatomy, no gear on animals, accurate vehicles; outer edge always dark (silver and gold become a thin line inside a black edge); cut.py peels any light grey rim. Patch ref: the concept patch-sheet.png (style only). Stencil ref: patch-pilot-2.
Prediction: ten serious, realistic patches with dark edges; stencils match. Risk: the style ref pulls the concept subjects; realism may lose legibility small.

## patch-set-1..9, stencil-set-1..9 (#329)
The other 90 in earning order, 10 a sheet; accents distinct within a sheet. Same prompts as pilot 2 plus: the outer rim is always black (no accent, blue or gold rim); cut.py also peels light blue rims. Patch ref: concept patch-sheet.png (style); stencil ref: its own patch sheet.

## patch-fix, stencil-fix (#329)
Redo of five from the sets: star came out red (reads as a real-world symbol), blast as a mushroom cloud, goldsword and goldtank without gold, flaregun as a revolver. 5x1 sheet; subjects made explicit.

## patch-rim-1..3, stencil-rim-1..3 (#329)
Fifteen patches whose outer ring is still light or coloured (pilot-2 ones predate the black-rim prompt; others missed it). Tier 1 edge now "thick black". Prediction: same subjects with a black outer rim.
patch-rim-2 and -3 came back without an image (text only); retried as -2b, -3b. 3b drew two rows of the same five: the top row is used.
