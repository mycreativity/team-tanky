// The duel result. Pure JavaScript (no DOM, no Three.js), part of the match's step
// (src/sim/match.js) in mode 'duel' only: a sandbox match never ends. No randomness.
//
// match.result = null or {winner: 0 | 1 | null, reason}, evaluated after every step (after
// combat and money, with match.time already advanced), the duel win rules in order:
//   1. a side whose HQ is destroyed (structures.js standing: the HQ is the only vital structure since #294; the Workshop, the
//      Tank Works, Plants and turrets never count) loses: the other side wins, reason 'base' (the key from before story 11:
//      the game log and the insights count old and new alike). The HQ stands from the start (match.js placeStartHq) and is never
//      rebuilt. Both HQs down in the same step: a draw, {winner: null, reason: 'draw'}. This comes before the clock, so the HQ
//      dying in the step the clock runs out still wins;
//   2. at RULES.matchTime (match.time >= matchTime, with TIME_SLACK for the float sum of the
//      steps), reason 'damage': the side whose HQ lost more hit points (absolute, damageTaken) loses; equal damage:
//      {winner: null, reason: 'damage'} (a draw on the clock; 'draw' is only the double kill of rule 1, so the page tells the two
//      apart by the reason).
// A side with no tanks and no money is not out: its buildings are the life.
// When the result is set, the event {type: 'ended', winner, reason} is added once, and
// stepMatch does nothing more (match.js); matchBusy (combat.js) is false, and orderMove and orderAttack refuse with the
// reason 'ended'. The battle itself plays on for some seconds, for the eye only (issue #355, aftermath.js): tanks drive, shells land,
// and nothing of it counts. What is stored of a match is read at the decision, before the first of those steps.
// The result comes after combat in the same step, so the deciding step can still fire: its
// events may read 'shot', 'destroyed', 'ended'.

import { RULES } from './rules.js';
import { standing } from './structures.js';

const TIME_SLACK = 1e-6; // seconds; the float sum of SIM_DT steps may fall this short of matchTime
const DAMAGE_SLACK = 1e-6; // hp; float sums of the hits

/** Hit points the HQ of `side` lost over the whole match (structures.js damageStructure: its vital buildings, the HQ alone). */
export const damageTaken = (match, side) => match.vitalDamage[side];

/** The duel result for the match as it stands (see the header), or null while it runs. */
export function duelResult(match) {
  const up0 = standing(match, 0), up1 = standing(match, 1);
  if (!up0 && !up1) return { winner: null, reason: 'draw' };
  if (!up0 || !up1) return { winner: up0 ? 0 : 1, reason: 'base' };
  if (match.time < RULES.matchTime - TIME_SLACK) return null;
  const d0 = damageTaken(match, 0), d1 = damageTaken(match, 1);
  return { winner: Math.abs(d0 - d1) <= DAMAGE_SLACK ? null : d0 < d1 ? 0 : 1, reason: 'damage' };
}

/** Sets match.result and adds the 'ended' event when the duel is decided (see the header). */
export function stepResult(match) {
  if (match.result) return;
  const r = duelResult(match);
  if (!r) return;
  match.result = r;
  match.events.push({ type: 'ended', winner: r.winner, reason: r.reason });
}
