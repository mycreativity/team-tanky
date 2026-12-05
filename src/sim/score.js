// The score meters (polish task 15): match.score = [side 0, side 1], seconds from 0 to
// RULES.scoreTarget. Pure JavaScript (no DOM, no Three.js), part of the duel's step
// (src/sim/match.js, after the bars of capture.js). No randomness.
//
// The rule: a side's meter runs while that side owns at least HOLD_TO_SCORE (2) of the
// capture points, +SIM_DT a step (+1 a second), up to scoreTarget; it never drains, and with
// one point or none it stands still. Only one meter can run at a time (2 + 2 > 3 points), and
// on a level with a single point (no capture_points.json) neither ever runs.
// match.scoring = [side 0 running, side 1 running]; a change adds {type: 'scoring', side, on}.
// Milestone 3 (money from points) reuses scoringSide as the condition for income.

import { SIM_DT } from './drive.js';
import { RULES } from './rules.js';

export const HOLD_TO_SCORE = 2; // points a side must own for its meter to run
const SLACK = 1e-6; // seconds; the float sum of SIM_DT steps may fall this short of scoreTarget

/** The side that owns at least HOLD_TO_SCORE of the bars `capture` ([{owner}]), or null. */
export function scoringSide(capture) {
  let zero = 0, one = 0;
  for (let i = 0; i < capture.length; i++) {
    if (capture[i].owner === 0) zero++;
    else if (capture[i].owner === 1) one++;
  }
  return zero >= HOLD_TO_SCORE ? 0 : one >= HOLD_TO_SCORE ? 1 : null;
}

/** True when `score` (seconds) has reached scoreTarget. */
export function scoreReached(score) {
  return score >= RULES.scoreTarget - SLACK;
}

/** One step of the meters (see the header); adds 'scoring' events. */
export function stepScore(match) {
  const runs = scoringSide(match.capture);
  for (let side = 0; side < 2; side++) {
    const on = runs === side;
    if (on) {
      const s = match.score[side] + SIM_DT;
      match.score[side] = scoreReached(s) ? RULES.scoreTarget : s;
    }
    if (on !== match.scoring[side]) {
      match.scoring[side] = on;
      match.events.push({ type: 'scoring', side, on });
    }
  }
}
