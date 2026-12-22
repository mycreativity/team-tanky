// Money (polish task 17): match.money = [side 0, side 1] and match.rate = [side 0, side 1], the
// money each side has and earns a second. Pure JavaScript (no DOM, no Three.js), part of the
// duel's step (src/sim/match.js, before the result). No randomness. Buying (orderBuy) and the
// spawn spot live in match.js, beside the other orders.
//
// The rule (issue #90): every side earns a rate that grows with the match clock, always: RULES.income (2500) a second
// at 0:00, rising in a straight line to RULES.incomeEnd (4000) at RULES.matchTime (15:00), and staying there after it
// (incomeAt). It is a pure function of match.time, so the server, a replay and the bot all get the same money; the page
// is sent the rate (match.rate, in every full state and snapshot) and does not compute it.
// Money is a whole number (issue #32: every amount x1000, shown with K by src/ui/money_format.js). The income
// of a second is spread over its STEPS_PER_SECOND steps with an integer carry per side (match.moneyCarry,
// in 1/STEPS_PER_SECOND units of money): each step adds the rate to the carry and pays the whole units in
// it, so money stays an integer and a second pays exactly the rate (2500 a second: 83 or 84 a step).
// It starts at RULES.startMoney.
// Issue #366 (tried and off, RULES.structure.plant.income 0): each finished Plant of a side adds that much a second to its rate.

import { SIM_DT } from './drive.js';
import { RULES } from './rules.js';

export const STEPS_PER_SECOND = Math.round(1 / SIM_DT); // 30: the carry's unit is 1/30 of a unit of money

/**
 * Money a second for each side at match time `time` seconds (see the header): RULES.income at 0, RULES.incomeEnd at
 * RULES.matchTime and after, linear between; a whole number (rounded down; rules_limits.js keeps both published values whole).
 */
export function incomeAt(time) {
  const start = Math.max(0, RULES.income), end = Math.max(0, RULES.incomeEnd ?? RULES.income);
  const share = RULES.matchTime > 0 && Number.isFinite(time) ? Math.min(1, Math.max(0, time / RULES.matchTime)) : 0;
  return Math.max(0, Math.floor(start + (end - start) * share));
}

/** The rate at the start of a match: RULES.income. */
export const incomeRate = () => incomeAt(0);

/** Whether `money` buys a tank of `kind`. */
export function canAfford(money, kind) {
  const cost = RULES.cost[kind];
  return Number.isFinite(cost) && Number.isFinite(money) && money >= cost;
}

/** Money a second the finished Plants of `side` make (issue #366): RULES.structure.plant.income each, nothing while one rises or once it fell. */
export function plantIncome(match, side) {
  const each = RULES.structure.plant?.income ?? 0;
  if (each <= 0) return 0;
  let n = 0;
  for (const s of match.structures) if (s.side === side && s.kind === 'plant' && s.built >= 1 && !s.ruin) n++;
  return n * each;
}

/** One step of income for both sides at the match's clock; match.rate is the rate credited. */
export function stepMoney(match) {
  const carry = match.moneyCarry, all = incomeAt(match.time);
  for (let side = 0; side < 2; side++) {
    const rate = all + plantIncome(match, side);
    match.rate[side] = rate;
    carry[side] += rate;
    const paid = Math.floor(carry[side] / STEPS_PER_SECOND);
    carry[side] -= paid * STEPS_PER_SECOND;
    match.money[side] += paid;
  }
}
