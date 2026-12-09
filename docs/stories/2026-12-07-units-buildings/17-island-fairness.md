# 17: island_03 side fairness (t68)

**Status:** in progress.

## Problem

Bot against bot on island_03 favoured side 0 (the bay base): the model 36 / 12 on seeds 1-48 (old opening), where t51 (3f293ea) had measured 48 % ± 5 over 397 duels.

## Measurements (bot vs bot, island_03, old opening, a fresh nav grid per duel)

| commit | seeds | side 0 / side 1 |
|---|---|---|
| 206496c (t51 merged) | 1-96 | 48 / 48 |
| 9da1395 (HEAD at start) | 1-48 | 36 / 12 |

Method note: a harness that reused one nav grid for all duels gave 24 / 24 at HEAD; the structures of earlier duels stayed blocked in it, so those runs are void.
