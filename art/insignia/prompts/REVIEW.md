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

## game-patch-1, game-patch-2, game-stencil-1, game-stencil-2 (#472)
Twenty insignia that only this game can have, of which the best 12 to 16 go to the owner. Call: 21:9 1K; the patch sheets take 2 refs (patch-set-8 for the thread, game/ref-<n>.png for the machines' shapes), the stencil sheets 1 ref (their own patch sheet). About $0.04 each.
Prediction: ten joined animals and machines a sheet; bolder and simpler than the first hundred. Weak spots expected: Flanker and One on one (two subjects in one cell), Dry River (a scene, may lose its silhouette), Badger den.
Risks guarded: green game models as refs (only their shape; no green thread); helmets on animals ("no clothes or helmets"); the grey ref background ("not its grey background"); people round vehicles ("no people"); badges on the armour ("blank, unmarked").
Result: sharp and readable. Different from the prediction: Tube beetle came out as a rhinoceros, the gecko wears a vest, the scorpion's rocket box has a scribble like lettering, the riverbed has a railway.

## game-patch-fix (#472)
Redo of five (beetle, gecko, scorpion, river, and the bison with gun barrels for horns), 5 x 1, 1 ref (style). Subjects made explicit: "an insect", "nothing on its body", "blank steel", "no rails". Prediction: five taller designs; the beetle may lose its horn from above.
Result: the first call gave text only (cost $0.017), the same prompt again as -b gave five good ones; the bison with gun barrels is the better one.

## game-patch-3 (#472)
Five again, 5 x 1, 1 ref (style): Long beak (its smoke reads as a cigarette), Long shot (the tank was cut off by the cell), One on one (too thin), Flanker (two heads and a car: busy at 30 px), Popped top (the hull takes half the cell). Prediction: larger, simpler shapes.

Result of game-patch-3: nine cells in place of five, all usable; the picks are in game/cut_game.py. Sixteen chosen, three in reserve (One on one, Popped top, Badger den).
game-stencil-1, -2: 16:9 1K, 4 x 2, 1 ref (game/stencil-ref-<n>.png), the prompt of the other stencils. Prediction: the same eight silhouettes in flat paint.

## game-patch-4 (#486)
The Fox, and the three unit insignia whose machine is not the unit's: Flanker (a four-wheeled car without a turret; the Jackal has eight wheels and a turret), Long shot (a rounded old tank; the Lynx is flat, with a wedge turret) and Steel wing (a stub wing with a tailplane; the Condor's drone is a swept delta with fins on its wing tips). Two versions of each on one 4 x 2 sheet, so one call gives a choice.
Call: 16:9 1K, 2 refs: img/raw/patch-set-8.png (thread only) and game/ref-3.png (the game's models in plain grey, rendered from assets/models, shapes only).
Prediction: cells 2, 3, 5 and 6 good; the fan of six rockets in cell 1 may miscount; the wing-tip fin of cell 4 may turn into a tailplane.
Risks guarded: 160 px sprites were weak shape references, so 400 px model renders plus words; the count of wheels and rockets named; "blank, unmarked"; no green thread.
Result of game-patch-4: seven of eight usable, all machines right; picked cells 5, 2, 3 and 4 (cell 6 has two heads, cell 8 grew a tailplane, cell 1 is thin at 30 px).

## game-stencil-3 (#486)
Call: 1:1 1K, 2 x 2, 1 ref (game/stencil-ref-3.png). The prompt of game-stencil plus light faces for the machines: they are dark in the patches and would vanish on dark paint.
Prediction: the same four silhouettes in flat paint, the machines light. Risk: the red dots of the launcher may turn ochre.

## game-patch-5 (#431)
The Armadillo: the animal with the unit's own plates, short gun and blade. Four versions on one 2 x 2 sheet, so one call gives a choice.
Call: 1:1 1K, 2 refs: img/raw/patch-set-8.png (thread only) and game/ref-4.png (the model in plain grey from the front and the rear, shapes only).
Prediction: cells 1 and 3 good; cell 2 may turn into a rat; cell 4 may lose the barrel. Pick the one that is clearest at 30 px.
Result of game-patch-5: all four usable, the best round yet; picked cell 1 (turret, plates and earth: digs in and fires), the others stay in reserve.

## game-stencil-4 (#431)
Call: 1:1 1K, 2 x 2, 1 ref (the raw sheet game-patch-5 itself). The prompt of game-stencil-3 with light plates and ochre earth.
Prediction: the same four silhouettes in flat paint. Risk: too many small rivets and claws for 30 px.
