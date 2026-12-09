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
