# Review of the prompts (rules: .claude/skills/generate-images)

## appicon-sheet (#474)
- Call: 1:1, 2K (four cells of about 1000 px, so the chosen one is sharp at 512 without a second call), 1 reference (assets/ui/keyart/forged.jpg: the tank's shape and paint).
- Goal: a phone icon that says tank and valley at 48 px. The flat silhouette of today reads as a letter E or a gun on a small screen.
- Prediction: 1 and 2 usable, 3 the calmest, 4 the darkest. Risks: the head-on gun foreshortens into a blob; the cells get rounded corners; small marks on the armour; the V of the ridges too subtle.
- Guards: "just past the viewer", "sharp corners", "blank and unmarked", the V described as the shape of the sky.
- Result: all four usable, no marks, no text. The owner chose concept 1 (23 December 2026) after first keeping the old silhouette. Concept 4 disappears at 48 px.

## appicon-wide (#474)
- Call: 1:1, 2K, 1 reference (img/appicon-1.png). An adaptive Android icon shows a circle of 72 of the 108 dp and keeps only 66 dp safe; in concept 1 the tank is 84 % wide, so a round mask cuts the tracks.
- Prediction: the same tank, smaller. Risks: it stays too large (then place it on extended edges by hand); the tank's details drift; the yellow shifts.
- Guards: the width in percent, "keep everything the same", "only the framing changes".
- Result: the same tank and more sky, but not smaller (85 % wide, asked 52 %). Not asked again: tools/images/app_icon.py sets it at 66 of the 108 dp and continues the flat edges.
