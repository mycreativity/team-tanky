# 17: island_03 side fairness (t68)

**Status:** owner decision 2026-12-09: fix the level (root fix). Level work in progress (see "Level fix" below).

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

## Level fix (owner decision 2026-12-09)

Owner: fix the level; preferred new point-symmetric base sites (base_sites.json) with mirrored room behind both HQs for a Workshop,
build.py only if base sites alone cannot do it. Gate: at least 200 seeds of bot duels on island_03, side win share 45-55 %.

Harness: whole duels as `tools/balance.mjs --bots` steps them (createMatch, a fresh nav grid per duel, createBotDriver per side, the
model as the policy), run in seed shards in parallel; per duel the winner, reason, Workshop sites, damage. "Live opening" is the
default RULES (200 money, no tanks), "old opening" the bot.test.js one (2 lights a side, no money). Checked against tests/bot.test.js:
the same seeds give the same 48 results.

### Baseline (HEAD 1bca660, the level as it was)

| opening | seeds | wins side 0 / 1 | side 0 share | base wins 0 / 1 | Workshops (every duel) |
|---|---|---|---|---|---|
| live | 1-200 | 139 / 61 | 69.5 % | 45 / 22 | (80, 191) / (360, 191) |
| live | 1001-1200 | 150 / 50 | 75.0 % | 43 / 21 | same |
| old | 1-200 | 135 / 65 | 67.5 % | 38 / 23 | same |

The old rule bot (12c2501) on seeds 1-48, old opening: 38 / 10, 18 base wins (the stored bar, reproduced).

### Base sites alone cannot do it

Every twin HQ pair that passes tools/base_sites.mjs's checks round the two start points (searched every 3 m within 80 m) lies in one
pocket north-east of the bay base (x 98-116, z 117-126). For each, the bot's Workshop site (bot_build.js pickSite 'behind', at the
start of a duel) is (80, 191) for side 0, 67-79 m from its HQ, and (355-375, 147-199) for side 1, 31-43 m from its HQ: 58-111 m
off the twin of side 0's. The placeable Workshop hexes show why: side 0 has open, flat ground south and south-west of the bay base
((80, 191), (95, 165), (105, 165)) whose twins are massif rock or its slope; side 1's room south of the massif base ((360, 191),
(355, 199)) has twins north of the bay base that are blocked (a coast rock formation at (95, 82) and low shore ground). (Two pairs
further north-west gave twin Workshops 105 m out, but only because canPlace accepts hexes off the map, x -15 and 465: a hole in
structures.js canPlace, not fixed here.)

### Twin Workshop rooms in build.py (first attempt, not the fix)

build.py: the ground north of the bay base copied from its twin south of the massif base (twin_copy, 24 m round (88, 86)), the coast
rock formation there dropped, a tor where the massif's twin lay (80, 192), the pines in the room copied from the twin room; scrap.json
re-laid by tools/scrap_layout.mjs (pairs 4 and 5 moved; the tool reproduces HEAD's file on HEAD's level). The rebuild is byte-identical
without the edit, and with it the height changes stay within the two edited spots; about 200 small props (bushes, stones, tufts) moved
island-wide (fill_detail draws them in sequence), no blocking prop outside the two spots changed. Both Workshops then stand on twin
hexes, (90, 87) and (360, 191), 40 / 37 m from their HQs (the hex grid is anchored at the origin, so a twin is up to 2.9 m off).

| variant | opening | seeds | wins 0 / 1 | side 0 share | base wins 0 / 1 |
|---|---|---|---|---|---|
| room copied, no pines copied (side 0 Workshop at (80, 87) once the scrap car near it is gone), old scrap | live | 1-200 | 94 / 105 | 47.2 % | 20 / 23 |
| same | live | 1001-1200 | 105 / 95 | 52.5 % | 18 / 19 |
| same | old | 1-200 | 88 / 111 | 44.2 % | 11 / 22 |
| room and pines copied (twin hexes), old scrap | live | 1-200 | 79 / 120 | 39.7 % | 12 / 30 |
| same | live | 1001-1200 | 97 / 103 | 48.5 % | 14 / 19 |
| same | old | 1-200 | 96 / 103 | 48.2 % | 16 / 21 |
| room and pines copied, new scrap | live | 1-1000 | 366 / 627 | 36.9 % | 48 / 126 |
| same, bases swapped (side 0 takes the massif base) | live | 1-1000 | 604 / 394 | 60.5 % | 143 / 60 |

With twin Workshop sites the bias turns round and follows the base: the massif base wins about 62 % either way. Mean damage per duel
(1000 seeds, live): Workshops 485 (bay) / 422 (massif), HQs 522 (bay) / 207 (massif); the bay HQ fell in 127 duels, the massif HQ in
48. Before the edit the bay HQ took the smaller share (story measurements above: 343 / 661 per duel). Two 200-seed blocks of one
variant differ by up to 9 points: 200 seeds are too few to steer by, so variants are judged on 1000 seeds, both ways round.

On seeds 1-48 (old opening) with this variant: the model 14 / 34 (9 base wins), the teacher 16 / 32 (9), the old rule bot (12c2501
with these level files) 20 / 28 (12). The bar's 18 came mostly from the bias (17 of the 18 base wins were side 0's).
