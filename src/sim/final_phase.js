// The final phase of a duel (issue #356): from RULES.finalPhase.seconds before the clock runs out both sides earn `money` times as much, both HQs take
// `hq` times the damage, and a change of lead is news. Pure JavaScript, part of the match's step; no randomness, no clock but match.time.
//
//   - It hangs on RULES.matchTime and RULES.finalPhase alone, so it follows both when they change in /admin. A phase longer than the match is the whole
//     match; `seconds` 0: there is none. A factor of 1 changes nothing.
//   - The HQ's factor is on the hit itself, before the health, the score and the 'hit' event (combat.js, laser.js: hqFactor): what the HQ loses is what
//     counts, so the health bar, the score (stats.js damageDone) and the winner (result.js) tell the same story.
//   - The lead (stepLead): the event {type: 'lead', side} when the other side than the last one told is ahead (result.js scoreOf). To both sides, at the
//     same match time, at most once every LEAD_GAP seconds: a change within that time waits, and is dropped when the lead has changed back. Equal scores are nobody's
//     lead. The opening banner of the phase stands BANNER_S seconds: no 'lead' before it is gone.
//     match.lead = null | {side: the last one told or ahead at the start (null: equal), next: the match time from which a change may be told}.

import { RULES } from './rules.js';
import { STRUCTURES } from './structures.js';
import { scoreOf } from './result.js';

export const LEAD_GAP = 5; // seconds of match time between two changes of lead that are told
export const BANNER_S = 4; // seconds the banner of the phase stands (src/ui/moments.js)
const SLACK = 1e-6; // seconds: the float sum of the steps (as result.js)

/** The match time at which the phase starts; Infinity without one. */
export const finalStart = () => (RULES.finalPhase.seconds > 0 ? Math.max(0, RULES.matchTime - RULES.finalPhase.seconds) : Infinity);

/** Whether match time `time` lies in the phase. */
export const inFinal = (time) => time >= finalStart() - SLACK;

/** Whether `match` is in its final phase now: a duel that runs. */
export const isFinal = (match) => match.mode === 'duel' && !match.result && inFinal(match.time);

/** What the income of match time `time` is multiplied by. */
export const moneyFactor = (time) => (inFinal(time) ? RULES.finalPhase.money : 1);

/** The same for a hit on an HQ. */
export const hqFactorAt = (time) => (inFinal(time) ? RULES.finalPhase.hq : 1);

/** What a hit on `building` is multiplied by: the HQ's factor in the phase (a hall is hit as its HQ, structures.js wholeOf), else 1. */
export const hqFactor = (match, building) => (STRUCTURES[building.kind]?.vital && isFinal(match) ? hqFactorAt(match.time) : 1);

/** The side that is ahead on `score` [side 0, side 1], or null. */
export const leaderOf = (score) => (score[0] === score[1] ? null : score[0] > score[1] ? 0 : 1);

/** One step of the lead (see the header); after the result of the step, so the step that decides the match tells no lead. */
export function stepLead(match) {
  if (!isFinal(match)) return;
  const side = leaderOf(scoreOf(match));
  if (!match.lead) { match.lead = { side, next: match.time + BANNER_S }; return; }
  if (side === null || side === match.lead.side || match.time < match.lead.next - SLACK) return;
  match.lead.side = side;
  match.lead.next = match.time + LEAD_GAP;
  match.events.push({ type: 'lead', side });
}
