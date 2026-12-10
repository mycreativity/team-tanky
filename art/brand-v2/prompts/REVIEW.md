# Image prompts: review before sending (issue #94)

Checked against Google's prompting guidance for Gemini image models (narrative scene, numbered
references with a role each and what not to take, aspect stated in the prompt as well as in
image_config, quiet zones named, blank surfaces described positively plus one short exclusion line).

| Prompt | Refs (in order) | Size | Expected result | Risks and what was done about them |
|---|---|---|---|---|
| a-keyart | heavy_tracked_sheet, bg-wide | 21:9 1K | Drone photo of a tank column on the island road, muted olive/teal, grain, menu space left | Could add HUD crosshairs ("reconnaissance"): a sentence says plain photograph without overlays. Tank count may differ from four: acceptable. |
| b-keyart | heavy_tracked_sheet, bg-fight | 21:9 1K | Low-angle cinematic of our wedge-turret tank out of smoke, enemies rust-red in the haze | The first test (no tank sheet) gave a WW2 tank: now image 1 is the tank sheet with shape named. Paint might come out grey: image 2 named only for colours. |
| c-keyart | heavy_tracked_sheet, light_wheeled_sheet | 21:9 1K | B&W 35 mm documentary photo, vehicles and wreck in the left half | May centre the subject: the right 45 % is named as covered by a text column. May colourise: "black-and-white" stated once, no colour words elsewhere. |
| textures-sheet | none | 1:1 2K | 2×2 materials on magenta gutters: gunmetal, scorched steel, contour lines, paper | Cells may be uneven or bleed: cut by finding the magenta gutters, not fixed quarters. Heat tint changed from "rainbow" to brown-blue so nothing is near the key colour. Contour maps usually carry numbers: asked for unlabelled lines. |

Expected cost: 3 × $0.039 + one 2K sheet (about $0.07) ≈ $0.19.

## avatars-sheet (3:2, 1K, 1 reference: b-keyart)

Predicted: six painterly crew portraits in a 3×2 grid on magenta gutters, each about 380 px square, same uniform colour. Use: cut each cell, show at 24–40 px in the match bar and lobby.
Risks: cells may not be exact squares (cut to the centre square); patches may get fake text (asked for blank patches); the model may echo the key-art scene behind heads (asked for a plain olive-grey ground, take only style from image 1); faces may drift towards one look (each is described by age, hair and headgear).

## appicon-sheet (1:1, 1K, 2 references: heavy_tracked_sheet, b-keyart)

Predicted: four 470 px concepts: smoke close-up, yellow silhouette, top-down, steel badge. Concepts only; the chosen one is redone at 2K.
Risks: the model may round corners or add a frame (asked for full-bleed, sharp corners); the badge may grow fake lettering (stated blank); the silhouette needs one clean, flat background to read at 60 px.

## avatars-sheet-2 (1:1, 1K, 2 references: b-keyart, avatars-sheet)

Owner on round 1: the avatars look too alike; wants tougher and more extreme characters, maybe colour, so players stand apart.
Predicted: nine bold portraits, each on its own flat colour (red, mustard, teal, orange, cobalt, violet, green, hazard yellow, slate), about 320 px a cell. The colour field is what separates players at 28 px; the silhouette (mask, mohawk, beard, dog) separates them at 48 px.
Risks: a coloured ground near magenta could confuse the gutter cut (no pink or magenta grounds; violet is deep); the skull balaclava or the war paint may tip towards gore (described as a printed pattern and a paint stripe); image 2 may pull every face back to the same uniform (asked to take only the painting style).
