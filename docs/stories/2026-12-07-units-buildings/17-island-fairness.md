# 17: island_03 side fairness (t68)

**Status:** in progress.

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
