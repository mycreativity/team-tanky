# t31 side bias (island_03): report

Finding: the bias is the MAP, not the sim or the bot. No code fix shipped; the fix is a Blender edit (below).

Baseline (bot vs bot, `exp.mjs`, 100 seeds per row, 95% CI about +-9.5 points): side 0 share of decided duels 66% (order 1,0), 63% and 65% (order 0,1, seeds 1-100 and 101-200). Pooled 200 seeds: 127/200 wins, 64% +-7.

| # | hypothesis | experiment | result |
|---|---|---|---|
| 1 | sim order (side 0 first) | read stepMatch: combat uses shells in flight, deaths applied after all tanks fire, money and HQ defence symmetric per step. Bot driver order 0,1 vs 1,0 | 63-65% vs 66%. No effect. |
| 2 | map asymmetry | (a) route time base to base: 35.2 s vs 35.3 s (277 vs 282 m): symmetric. (b) heightmap: 14 m plateau (x 170-230, z 100-170) in front of the bay base (side 0), centre about x 200 vs island centre 225. (c) swap bases in memory (side 0 takes the massif base, side 1 the bay) | side 0 share drops 64% -> 42% (84/200). The bias follows the base, not the side index. |
| 3 | bot side dependence | read bot.js: only side/foe; muster, slot, retreat points come from the own-to-enemy base vector | none found; swap result agrees (residual about 8 points is within noise) |
| 4 | RNG order | bot seeds seed*31+side; sim rng not drawn per side | none beyond noise |

Mechanism: fights land around x 214-262 (mean x of side-0 losses 214, side-1 losses 262): the east foot of the plateau, side 0 shooting from high ground (height range bonus, sight). 40 duels: side 0 hit rate 67% (158/235) vs side 1 51% (102/201); kills 518 vs 420.

Why no code fix: sim and bot are fair. Base/HQ placement lives only in exported level files (`levels/island_03/level.json` bases, `base_sites.json`); geometry is a Blender job. A start-money handicap for side 1 was tested (+25 / +60 / +120 -> side-0 share 56% / 64% / 54%; +300 -> 4%): chaotic because buying is quantised, and not a root fix. Not shipped.

Owner edit in Blender (levels/island_03/build.py or its blend): make the mid plateau symmetric about x = 225 (shift it east about 25 m, or mirror it), or add an equal high-ground feature in front of the massif base. HQ spots (88,154) and (368,144) are not mirror images either (z 154 vs 144; 137 vs 143 m from the centre line): mirror them too. Then rerun `node .superpowers/sdd/2026-12-06-t31-side-bias/exp.mjs 100 01` and `... 100 01 101`; target 45-55%.
