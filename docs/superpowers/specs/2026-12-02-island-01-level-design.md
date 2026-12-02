# Island 01: level design

Approved by the owner on 2 December 2026 ("je voorgestelde level is tof om mee te beginnen. doe maar"). The visual proposal is at https://claude.ai/artifact/UAFeLKK5AM8sanCjjg8KYa (private to the owner).

## Why

The density round made island 01 full but generic: small woods everywhere, stones here and there, the odd marsh. The owner wants a designed level. That means places you recognise and can name, places that matter strategically, more height difference, large plateaus, pines and round-crowned trees kept apart, and room for vehicles to manoeuvre.

## Goals

- Three routes between the bases, each a different choice:
  - **North:** fast, open, along the cliff tops.
  - **Centre:** over the Tableland, slow climbs, commanding.
  - **South:** slow (mud), hidden in woods.
- Links between the routes cross the open fields on each side of the centre.
- Nine named places. Coordinates are in metres on the current 1100 × 580 level.

| # | Place | Where | Height | What it is |
|---|---|---|---|---|
| 1 | Fleet Bay | bay base (142, 298) | 2–4 m | fleet base, beach, fisherman's hut |
| 2 | Pine Ridge | about (315, 196), about 140 × 100 m | ~12 m | fleet's home plateau, pines on the rim, 2 ramps |
| 3 | The Tableland | about (565, 282), about 190 × 150 m | ~26 m | central plateau; open top, a few granite tors, the signal tower ruin; 3 ramps (west and east switchbacks, south gully from the mire) |
| 4 | Massif Shoulder | about (802, 398), about 140 × 100 m | ~12 m | mountain faction's home plateau, twin of Pine Ridge |
| 5 | The Massif | massif base (975, 300), rock at (975, 236) | base 6 m | mountain faction's base under the granite massif |
| 6 | Old Bridge | about (704, 146) | — | a gorge runs from the Tableland's north rim to the north coast; the north route crosses it only here |
| 7 | The Ford | about (412, 452) | — | a stream runs from the mire to the south beach; a shallow, stony crossing; twin of the Old Bridge |
| 8 | Mire Valley | about (565, 440), about 240 × 70 m | 0.5–1.5 m | mud, standing water, a dark round-crowned wood |
| 9 | Westwood & Eastwood | about (290, 412) and (832, 178) | — | two big round-crowned woods, each with a woodcutter's hut in a clearing |

- **Fairness:** half-turn symmetry about the centre (558, 298). Every feature that matters has a twin on the other side. Distances from each base to the Tableland's ramps match within 5%. The looks differ on purpose: bay and pines versus granite massif.
- **Height:** plateau edges are rock walls (`cliff_wall`, cliff kit) or steep earth banks that tanks cannot climb (`MAX_SLOPE_TAN` 0.95). Ramps keep paths at 16% or less, so the climbs use hairpins. Rolling hills of 4–8 m sit between the plateaus.
- **Trees by family:**
  - Tall pines grow on the coast, ridges and plateau rims, open with gaps.
  - Round-crowned (`pine_dense`) trees grow in the low woods: Westwood, Eastwood and around the mire.
  - The two families mix only at wood edges.
  - Bay Fields (x ≈ 380–470) and East Fields (x ≈ 660–760) stay largely open for manoeuvring.
- **Room for gameplay that is still being designed:**
  - Leave three flat build pads of about 16 m near each base.
  - Leave a flat, open ring about 25 m across around the signal tower (a likely capture point).
  - Leave about six flat candidate sites of about 12 m for resource buildings, in twin pairs: near each home plateau, near each wood, and two contested ones near the Tableland's foot.
  - All of these are markers in the level data: a new `"sites"` list in `level.json` with `{kind, x, z, r}`.

## Non-goals

- Gameplay rules: economy, capture, units. These are a separate design.
- A new coastline. The current coast and sea work stays; only the gorge mouth and the stream mouth cut into it.
- Phone performance (phase 2).

## Anti-goals

- Generic scatter: no evenly spaced clumps.
- A visible grid in the look.
- Mixed pine and broadleaf woods.
- A route that is strictly best.

## Constraints

- The level format (`src/world/level.js`), extended only with `"sites"`.
- Byte-identical rebuilds.
- `npm test` stays green, including C4, props on the ground, two routes, and base-to-base driving for every route.
- **Bake heights:** `bake.png` B stores the sun-clear height up to 25.5 m. With 26 m plateaus plus trees, the builder checks whether that limit clips and extends the encoding if it does (for example a 0.2 m step).
- Phase 1 performance target: about 60 fps at full screen on the owner's Mac.

## New kit pieces

- **`ruin_tower`:** a broken stone and timber signal tower, early 20th century, built for breaking like the huts (planks, stones and roof as `_PART` numbers), with a far LOD and a collider.
- **`bridge_old`:** a stone or timber bridge over the gorge. It must be drivable on its deck.
  - The nav grid needs the bridge deck as open ground over the gorge.
  - The builder chooses how: either the deck is part of the height map with the gorge passing beneath as a gap, or the gorge is shallow at the crossing and the bridge is visual. Whichever is chosen, it is recorded.
- **`hut_woodcutter`:** already being built in Task 14 fix round 2; it moves into Westwood and Eastwood.

## Left to the builder

- Exact shapes, ramp positions, hill placement and path curves within the table above.
- Placement of detail and small groups, by rule.
- The opening view: a composed view that shows at least one landmark.
