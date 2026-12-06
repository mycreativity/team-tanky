# 23 More contrast on the tanks: an accent colour

**Model:** Sonnet. Blender kit models plus side colours.

**Owner (6 December 2026):** "kun je ook iets meer contrast aan brengen in de eenheden? ze zijn nu erg groen of bruin. Er mag best een accent kleur bij oid. Zodat het allemaal wat beter te zien is."

## Design (controller's call)

1. **An accent on every tank, using the existing flag part.** `tools/blender/kit/tanks.py` has `TANK_PARTS["flag"] = 6`, which the tank shader tints with `uFlag` (the side's `mark`). Today only the base uses it. Add to `tank_light` and `tank_heavy` (near and `_far`):
   - a band round the turret;
   - a recognition plate on the turret roof, readable from the game's high camera.
   On `_far`, a simple roof plate is enough.
2. **Brighter accents.** Add an `accent` colour per side in `src/ui/sides.js` and feed it to `uFlag` for tanks (the base flag may use it too).
   - Side 0: light sky blue, about `#5cc8ff`.
   - Side 1: yellow-orange, about `#ffb22e`.
   Tune both under the game's sun: they must read apart at overview zoom on a phone, and for colour-blind players (a light/dark difference as well as a hue difference). Keep `SIDE_COLOR`/`mark` for rings and the HUD unless the accent reads better there too; if you change `SIDE_COLOR`, `style.css` `--you`/`--enemy` must follow (tests/sides.test.js guards it).
3. **Hull paint a touch lighter,** so the tanks stand off the grass, without losing the green/dark-blue against red/brown read. Side 0 paint is now `#304f57`, side 1 `#a5553a`.
4. Rebuild the models headless: `/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/blender/kit/tanks.py`. Re-run `tools/write_sizes.mjs`. Re-render the buy-button pictures if the kit does that (`assets/ui/tank_*.png`).
5. Keep the triangle counts close to today's; report them.

## Acceptance

- [ ] `tests/tanks_kit.test.js` passes (near/far boxes match).
- [ ] Screenshots: before and after at overview zoom on a phone (844 x 390), with both sides in one view, and a close zoom of each tank in each colour.
- [ ] `npm test` passes.
