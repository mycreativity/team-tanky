// Money (polish task 17): match.money = [side 0, side 1] and match.rate = [side 0, side 1], the
// money each side has and earns a second. Pure JavaScript (no DOM, no Three.js), part of the
// duel's step (src/sim/match.js, before the result). No randomness. Buying (orderBuy) and the
// spawn spot live in match.js, beside the other orders.
//
// The rule: every side earns RULES.income (2) a second, always.
// The money is credited every SIM_DT step (rate * SIM_DT) and starts at RULES.startMoney. The
// float sum of the steps can fall a hair short of a whole number, so a price is compared with
// SLACK (canAfford) and the HUD shows whole units with the same slack.

import { SIM_DT } from './drive.js';
import { RULES } from './rules.js';

export const SLACK = 1e-6; // money units; the float sum of the steps may fall this short

/** Money a second for each side (see the header). */
export function incomeRate() {
  return RULES.income;
}

/** Whether `money` buys a tank of `kind`. */
export function canAfford(money, kind) {
  const cost = RULES.cost[kind];
  return Number.isFinite(cost) && Number.isFinite(money) && money >= cost - SLACK;
}

/** One step of income for both sides; match.rate is the rate credited. */
export function stepMoney(match) {
  for (let side = 0; side < 2; side++) {
    const rate = incomeRate();
    match.rate[side] = rate;
    match.money[side] += rate * SIM_DT;
  }
}
