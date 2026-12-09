# 17: island_03 side fairness (t68)

**Status:** needs an owner decision (every fix found changes a spec item of story 06 or 11, or the level).

## Problem

Bot against bot on island_03 favoured side 0 (the bay base): the model 36 / 12 on seeds 1-48 (old opening), where t51 (3f293ea) had measured 48 % ± 5 over 397 duels.

## Measurements (bot vs bot, island_03, old opening, a fresh nav grid per duel)

| commit | seeds | side 0 / side 1 |
|---|---|---|
| 206496c (t51 merged) | 1-96 | 48 / 48 |
| d3c2105 (story 09 structures) | 1-96 | 48 / 48 |
| d02c23b (story 06 Workshop) | 1-96 | 49 / 47 |
| 5914d01 (story 10 splash) | 1-96 | 49 / 47 |
| daef601 (story 11 win rule) | 1-96 | 65 / 31 |
| c993ca7 (t61 targeting) | 1-96 | 60 / 35 (1 draw) |
| 9da1395 (HEAD at start) | 1-48 | 36 / 12 |
| 9da1395, bases swapped in memory (side 0 takes the massif base) | 1-96 | 23 / 73 |
| 9da1395, STRIKE_WORKSHOP_SHARE 0 | 1-96 | 62 / 34 |

The bias came in with story 11 and follows the base (the bay base wins about 75 %), not the side index.

Method note: a harness that reused one nav grid for all duels gave 24 / 24 at HEAD; the structures of earlier duels stayed blocked in it, so those runs are void.

## Mechanism (measured at 9da1395, seeds 1-48)

- Story 11 made the clock count the damage to every vital building (the HQ and the Workshop), and a base win needs the Workshop down too.
- The bot's Workshop site (bot_build.js pickSite 'behind', furthest from the enemy HQ among the placeable hexes) is not the same for both sides, because the ground behind the two bases is not point-symmetric (the bay base has water north of it, the massif base rock south of it): side 0 builds at (80, 191), 67 m from its HQ and 67 m off the enemy's way in; side 1 at (360, 191), 37 m from its HQ and 37 m off the way in (within the strike's WS_ON_PATH 60 m).
- Workshop damage summed over 48 duels: side 0 1800, side 1 26380 (side 1's Workshop falls in most duels, side 0's in 2). HQ damage 16470 / 31730.
- Counting only the HQ on the clock (an experiment, not shipped: story 11's review made the Workshop count): 50 / 46 on seeds 1-96. damageTaken is read only by result.js, so this changes the scoring, not the play.
- STRIKE_WORKSHOP_SHARE 0 alone: 62 / 34 (the strike is not the only way side 1's Workshop gets hit: auto-targeting, the strike after the HQ). Side 0 forced to (95, 165), 39 m from its HQ: 32 / 15 (1 draw) on seeds 1-48, its Workshop then takes 12360 against side 1's 23380.
- The clock counting only the HQ on fresh seeds 1001-1200: 112 / 87 (1 draw), 56 %: base wins 44 / 14 (side 0's far Workshop is rarely found, so side 1 seldom finishes a base kill), clock wins 68 / 73. Not enough alone.
- An in-spec site rule (only sites behind the HQ, furthest from the enemy's way in: side 1 moves to (355, 199)): 71 / 25 on seeds 1-96. Worse.
- **Twin Workshop sites** (forced: side 0 at (155, 78), side 1 at its twin (295, 199); both 75 / 73 m from their HQ, 52 / 49 m off the way in, 211 / 210 m from the enemy HQ): **51 / 45** on seeds 1-96, base wins 25 / 23, every duel placed both Workshops.

Cause: the Workshop sites. Since story 11 a side's Workshop is half its life (the clock counts its damage, a base win needs it down), and the bot puts side 1's where side 0's army passes and side 0's where side 1's never looks.

No twin pair lies behind both HQs: the twin of (80, 191) is massif rock (12-19 m high, 71 of 169 cells blocked), the twin of (360, 191) bay water; of side 0's 10 placeable hexes only two have a placeable twin for side 1, (155, 78) and (170, 173), both on the flank or forward.

## Options (owner)

1. **Twin Workshop sites on twinned levels** (bot_build.js: on island_03 'behind' takes only hexes whose twin about the island centre side 1 can also use, best by the current score; fall back to today's rule when none). Measured 51 / 45. Changes story 06's "on the far side of the HQ from the enemy" on island_03: the Workshop stands on the flank, 75 m out. Small code diff, no level change.
2. **The clock counts only the HQ** (one line in result.js). 56 % on 200 seeds; reverses story 11's review decision; base wins stay lopsided.
3. **A new twin pair of base sites** where both sides have room behind (tools/base_sites.mjs, levels/island_03/base_sites.json) or a terrain edit in Blender: the root at the level, but a large change (bay doors, start slots, scrap routes, tests).
