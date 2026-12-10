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
