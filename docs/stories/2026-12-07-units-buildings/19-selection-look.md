# 19 Selection look: one yellow, hatched fills, draped lines, building outlines, centred ×

**Size:** S. **Depends on:** 15 (context menus).

## Owner words (8 December 2026)

- "ik wil de selectie rondjes en lijnen voor de route etc. een gele kleur geven."
- "een selectie lijn moet ook gerasterde vulling krijgen. Lijnen volgen altijd de vorm van het eiland."
- "als je HQ/gebouw selecteert moet daar ook zo'n selectie lijn omheen om aan te geven deze is geselecteerd. Maar niet een rondje, maar de vorm van het gebouw."
- "bouw paneel heeft een knop met kruisje, dit kruisje is niet goed uitgelijnd, staat te laag."

## Acceptance

1. Selection rings, route lines, destination ring, the move marker, a selected turret's range ring and a building's selection outline are one yellow: `SELECT_COLOR` in `src/ui/sides.js`. Side colours stay for side identity (edge markers, bars, flags). The attack target ring (tap and a selected tank's target) is the distinct orange `TARGET_COLOR`, so "selected" and "to be shot" are told apart; a refused order stays red.
2. The selection outline has a semi-transparent diagonal hatch inside it (world-space lines `HATCH_METRES` apart, a faint tint between, averaged out at a distance): a selected tank's ring, a selected building's footprint.
3. Every line, ring and fill is draped on the drawn terrain in the vertex shader (`createGroundMarks`, `src/render/tank_view.js`). Lines are resampled every 1.5 m (route) and fills are grids of vertices at most 1.5 m apart, so they follow hills and slopes without floating or clipping.
4. Selecting the own HQ, the Workshop or a turret draws the yellow outline plus hatched fill along the building's footprint (rotated rectangle, grown 0.4 m), not a circle. Geometry: `src/render/mark_shapes.js`; tests: `tests/selection_look.test.js`. Online and sandbox (shared `structure_view.js`).
5. The × of the build/context panel is two drawn bars centred in its 40 px button (`style.css` `.menu-close`), on phone and desktop.

Shortcut: the placement ghost's outline (green / red) is unchanged, and the hex overlay (`grid_overlay.js`) is not touched.
