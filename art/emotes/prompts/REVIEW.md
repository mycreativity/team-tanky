# Emotes (#503): prompts and results

One sheet per emote, 3:2 at 1K, 3 x 2 cells: steel on magenta (keyed out by `art/emotes/cut.py`), fire, sparks and flash on black (their brightness becomes the alpha). One reference: `art/brand-v2/img/appicon-1.jpg`, only for the paint. The first sheet is a test; the others wait for its result.

## skull
- Prediction: a good steel skull in the reference's paint; the jaw comes in another scale. Risks: the skull keeps a lower jaw; a tank part leaks in from the reference; pink light on the steel; the smoke's edge soft into the magenta.
- Guards: "the lower jaw is absent", "same scale", "take nothing of its subject", "clearly outlined edge", "no pink or magenta light".
- Result: as asked, all six usable. The gutters came out darker than the cells (harmless: the cells are cut at fixed thirds). The smoke, the sparks and the low fire serve all four emotes, so the other sheets do not ask for them.

## salute, locked, crushed
- Two references: the paint (appicon-1), and the skull sheet's own skull for the scale of detail.
- Prediction: good steel; the likely drift is in the pairs that must match (turret from the front and from the side; the wreck whole and flat). Risks: the turret of `salute` still has a gun; the barrel gets thin; numbers on the turret; magenta seen through the track.
- Guards: "it has no gun", "very thick, short and massive", "in the same scale", "blank and unmarked".
- Result: all three usable in the first round. The flash cell of `salute` came with a piece of barrel under it (cropped off). `crushed` came in uneven cells, so it is cut with boxes given by hand; its track had a straight left edge, which `cut.py` fades out. No second round was needed.

Total: four sheets, about 0.17 dollar (`img/cost-log.jsonl`).
