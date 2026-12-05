// Money (polish task 17): match.money = [side 0, side 1] and match.rate = [side 0, side 1], the
// money each side has and earns a second. Pure JavaScript (no DOM, no Three.js), part of the
// duel's step (src/sim/match.js, after the bars of capture.js and before the result). No
// randomness. Buying (orderBuy) and the spawn spot live in match.js, beside the other orders.
//
// The rule (the owner's words, 5 December 2026; values in RULES):
//   - every side earns RULES.income (5) a second, always;
//   - plus RULES.incomePerPoint (2) for each capture point it owns (capture.js owner);
//   - plus RULES.incomeBonus2 (5) while it owns at least HOLD_TO_SCORE (2) points, the same
//     condition that runs the score meter (score.js).
//   So 5 with no point, 7 with one, 14 with two, 16 with all three; on a level with a single
//   point 5, or 7 for its owner.
// The money is credited every SIM_DT step (rate * SIM_DT) and starts at RULES.startMoney. The
// float sum of the steps can fall a hair short of a whole number, so a price is compared with
// SLACK (canAfford) and the HUD shows whole units with the same slack.

import { SIM_DT } from './drive.js';
import { RULES } from './rules.js';
import { HOLD_TO_SCORE } from './score.js';

export const SLACK = 1e-6; // money units; the float sum of the steps may fall this short

/** Points `side` owns among the bars `capture` ([{owner}]). */
export function pointsOwned(capture, side) {
  let n = 0;
  for (let i = 0; i < (capture?.length ?? 0); i++) if (capture[i].owner === side) n++;
  return n;
}

/** Money a second for `side` with the bars `capture` (see the header). */
export function incomeRate(capture, side) {
  const owned = pointsOwned(capture, side);
  return RULES.income + RULES.incomePerPoint * owned + (owned >= HOLD_TO_SCORE ? RULES.incomeBonus2 : 0);
}

/** Whether `money` buys a tank of `kind`. */
export function canAfford(money, kind) {
  const cost = RULES.cost[kind];
  return Number.isFinite(cost) && Number.isFinite(money) && money >= cost - SLACK;
}

/** One step of income for both sides; match.rate is the rate credited. */
export function stepMoney(match) {
  for (let side = 0; side < 2; side++) {
    const rate = incomeRate(match.capture, side);
    match.rate[side] = rate;
    match.money[side] += rate * SIM_DT;
  }
}
