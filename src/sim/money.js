// Money (polish task 17): match.money = [side 0, side 1] and match.rate = [side 0, side 1], the
// money each side has and earns a second. Pure JavaScript (no DOM, no Three.js), part of the
// duel's step (src/sim/match.js, before the result). No randomness. Buying (orderBuy) and the
// spawn spot live in match.js, beside the other orders.
//
// The rule: every side earns RULES.income (2500) a second, always.
// Money is a whole number (issue #32: every amount x1000, shown with K by src/ui/money_format.js). The income
// of a second is spread over its STEPS_PER_SECOND steps with an integer carry per side (match.moneyCarry,
// in 1/STEPS_PER_SECOND units of money): each step adds the rate to the carry and pays the whole units in
// it, so money stays an integer and a second pays exactly the rate (2500 a second: 83 or 84 a step).
// It starts at RULES.startMoney.

import { SIM_DT } from './drive.js';
import { RULES } from './rules.js';

export const STEPS_PER_SECOND = Math.round(1 / SIM_DT); // 30: the carry's unit is 1/30 of a unit of money

/** Money a second for each side (see the header): a whole number (rules_limits.js keeps a published income whole). */
export function incomeRate() {
  return Math.max(0, Math.floor(RULES.income));
}

/** Whether `money` buys a tank of `kind`. */
export function canAfford(money, kind) {
  const cost = RULES.cost[kind];
  return Number.isFinite(cost) && Number.isFinite(money) && money >= cost;
}

/** One step of income for both sides; match.rate is the rate credited. */
export function stepMoney(match) {
  const carry = (match.moneyCarry ??= [0, 0]);
  for (let side = 0; side < 2; side++) {
    const rate = incomeRate();
    match.rate[side] = rate;
    carry[side] += rate;
    const paid = Math.floor(carry[side] / STEPS_PER_SECOND);
    carry[side] -= paid * STEPS_PER_SECOND;
    match.money[side] += paid;
  }
}
